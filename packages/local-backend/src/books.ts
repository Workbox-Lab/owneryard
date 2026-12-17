import {
  ProposalBook,
  proposalReference,
  type AuditLogView,
  type Caller,
} from "@tallyhand/core";
import { zaPack } from "@tallyhand/country-za";
import { formatZaMoney } from "@tallyhand/country-za/display";
import {
  createAuditLog,
  schema,
  seedBusiness,
  type Database,
} from "@tallyhand/db";
import { migratePglite, openPglite } from "@tallyhand/db/pglite";
import { ensureJobsTable, type Sql } from "@tallyhand/queue";
import { eq } from "drizzle-orm";
import { mkdir } from "node:fs/promises";

export type LocalBooks = {
  businessId: string;
  userId: string;
  sql: Sql;
  formatTotal(minor: bigint): string;
  createProposal(input: ProposalInput): Promise<ProposalRecord>;
  approveProposal(id: string, previewHash: string): Promise<ProposalRecord>;
  readProposal(id: string): Promise<ProposalRecord | null>;
  readAudit(): Promise<AuditLogView>;
  close(): Promise<void>;
};

export type ProposalInput = {
  kind: string;
  totalMinor: bigint;
  input: Record<string, unknown>;
  ledgerPayload: Record<string, unknown>;
  preview: Record<string, unknown>;
};

export type ProposalRecord = {
  id: string;
  status: string;
  previewHash: string;
  reference: string;
  ledgerRef: string | null;
  formatted: string;
  kind: string;
};

type Persisted = typeof schema.proposals.$inferSelect;

/**
 * Opens PGlite, applies migrations, and seeds one local business when the
 * directory is empty. The same directory is reused after a restart.
 */
export async function openBooks(dataDir: string): Promise<LocalBooks> {
  await mkdir(dataDir, { recursive: true });
  await migratePglite(dataDir);
  const handle = await openPglite(dataDir);
  await ensureJobsTable(handle);
  const seeded = await ensureBusiness(handle.db);
  const caller: Caller = {
    userId: seeded.userId,
    role: "owner",
    channel: "desktop",
  };
  const commits: string[] = [];
  const audit = createAuditLog(handle.db);
  const book = new ProposalBook({
    committer: {
      async commit(request) {
        commits.push(request.reference);
        return { ledgerRef: `local-${request.reference}` };
      },
    },
    audit,
    policy: () => ({
      writesPaused: false,
      staffApproveMaxMinor: 0n,
      twoPersonRule: false,
    }),
  });
  return {
    businessId: seeded.businessId,
    userId: seeded.userId,
    sql: handle,
    formatTotal(minor) {
      return formatZaMoney(minor);
    },
    async createProposal(input) {
      const commitsBefore = commits.length;
      const created = await book.create({
        businessId: seeded.businessId,
        caller,
        kind: input.kind,
        input: { ...input.input, totalMinor: input.totalMinor.toString() },
        ledgerPayload: input.ledgerPayload,
        preview: input.preview,
        totalMinor: input.totalMinor,
      });
      if (commits.length !== commitsBefore) {
        throw new Error("A proposal was committed before it was approved");
      }
      await handle.db.insert(schema.proposals).values({
        id: created.id,
        businessId: created.businessId,
        kind: created.kind,
        version: created.version,
        parentId: created.parentId,
        status: created.status,
        createdByUserId: created.createdByUserId,
        channel: caller.channel,
        input: { ...input.input, totalMinor: input.totalMinor.toString() },
        ledgerPayload: input.ledgerPayload,
        preview: input.preview,
        previewHash: created.previewHash,
        expiresAt: new Date(created.expiresAt),
      });
      return toRecord(created, input.totalMinor);
    },
    async approveProposal(id, previewHash) {
      const result = await book.approve(id, previewHash, caller);
      const current = await readRow(handle.db, id);
      const minor = minorFrom(current);
      switch (result.status) {
        case "committed":
          await handle.db
            .update(schema.proposals)
            .set({
              status: "committed",
              approvedBy: caller.userId,
              approvedAt: new Date(),
              approvalChannel: caller.channel,
              committedLedgerRef: { ledgerRef: result.ledgerRef },
            })
            .where(eq(schema.proposals.id, id));
          return {
            id,
            status: "committed",
            previewHash,
            reference: result.reference,
            ledgerRef: result.ledgerRef,
            formatted: formatZaMoney(minor),
            kind: current?.kind ?? "",
          };
        case "failed":
          await handle.db
            .update(schema.proposals)
            .set({
              status: "failed",
              error: { message: result.error },
            })
            .where(eq(schema.proposals.id, id));
          return {
            id,
            status: "failed",
            previewHash,
            reference: proposalReference(id),
            ledgerRef: null,
            formatted: formatZaMoney(minor),
            kind: current?.kind ?? "",
          };
        default: {
          const unreachable: never = result;
          throw new Error(`Unexpected approval result: ${String(unreachable)}`);
        }
      }
    },
    async readProposal(id) {
      const row = await readRow(handle.db, id);
      if (row === null) {
        return null;
      }
      return rowToRecord(row);
    },
    async readAudit() {
      return audit.read(seeded.businessId);
    },
    async close() {
      await handle.close();
    },
  };
}

async function ensureBusiness(
  db: Database,
): Promise<{ businessId: string; userId: string }> {
  const existing = await db
    .select({ id: schema.businesses.id })
    .from(schema.businesses)
    .limit(1);
  const found = existing[0];
  if (found !== undefined) {
    const member = await db
      .select({ userId: schema.memberships.userId })
      .from(schema.memberships)
      .where(eq(schema.memberships.businessId, found.id))
      .limit(1);
    const userId = member[0]?.userId;
    if (userId === undefined) {
      throw new Error("The local business has no owner");
    }
    return { businessId: found.id, userId };
  }
  return seedBusiness(db, {
    pack: zaPack,
    businessName: "Local books",
    timezone: "UTC",
    staffApproveMaxMinor: 0n,
    stepUpMinor: 0n,
    owner: { email: "owner@localhost", name: "Owner" },
  });
}

async function readRow(db: Database, id: string): Promise<Persisted | null> {
  const rows = await db
    .select()
    .from(schema.proposals)
    .where(eq(schema.proposals.id, id))
    .limit(1);
  return rows[0] ?? null;
}

function toRecord(
  created: {
    id: string;
    status: string;
    previewHash: string;
    reference: string;
    kind: string;
    totalMinor: bigint;
  },
  minor: bigint,
): ProposalRecord {
  return {
    id: created.id,
    status: created.status,
    previewHash: created.previewHash,
    reference: created.reference,
    ledgerRef: null,
    formatted: formatZaMoney(minor),
    kind: created.kind,
  };
}

function rowToRecord(row: Persisted): ProposalRecord {
  const minor = minorFrom(row);
  const ledger = row.committedLedgerRef;
  const ledgerRef =
    ledger !== null &&
    ledger !== undefined &&
    typeof ledger.ledgerRef === "string"
      ? ledger.ledgerRef
      : null;
  return {
    id: row.id,
    status: row.status,
    previewHash: row.previewHash ?? "",
    reference: proposalReference(row.id),
    ledgerRef,
    formatted: formatZaMoney(minor),
    kind: row.kind,
  };
}

function minorFrom(row: Persisted | null): bigint {
  const input = row?.input;
  if (
    input !== null &&
    input !== undefined &&
    typeof input.totalMinor === "string" &&
    /^\d+$/.test(input.totalMinor)
  ) {
    return BigInt(input.totalMinor);
  }
  return 0n;
}
