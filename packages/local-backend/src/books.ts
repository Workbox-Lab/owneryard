import { timingSafeEqual } from "node:crypto";

import {
  ProposalBook,
  ProposalError,
  proposalReference,
  type AuditLogView,
  type Caller,
} from "@tallyhand/core";
import { zaPack } from "@tallyhand/country-za";
import { formatZaMoney } from "@tallyhand/country-za/display";
import {
  createAuditLog,
  createRepositories,
  schema,
  seedBusiness,
  type Database,
} from "@tallyhand/db";
import {
  applyLedgerSetup,
  createBigcapitalLedger,
} from "@tallyhand/ledger-bigcapital";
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
  createSetupProposal(): Promise<ProposalRecord>;
  approveProposal(id: string, previewHash: string): Promise<ProposalRecord>;
  readMappings(): Promise<LedgerMappings>;
  listProposals(): Promise<ProposalRecord[]>;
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
  error: string | null;
};

export type LocalLedger = {
  baseUrl: string;
  apiKey: string;
};

export type LedgerMappings = {
  taxRates: { code: string; ledgerId: string }[];
  accounts: { key: string; ledgerId: string }[];
};

const LEDGER_NOT_CONNECTED =
  "The local ledger is not connected, so the setup proposal was not approved. This computer does not switch to a file ledger.";

type Persisted = typeof schema.proposals.$inferSelect;

/**
 * Opens PGlite, applies migrations, and seeds one local business when the
 * directory is empty. The same directory is reused after a restart.
 */
export async function openBooks(
  dataDir: string,
  ledger?: LocalLedger | null,
): Promise<LocalBooks> {
  await mkdir(dataDir, { recursive: true });
  await migratePglite(dataDir);
  const handle = await openPglite(dataDir);
  await ensureJobsTable(handle);
  await failInterruptedCommits(handle);
  const seeded = await ensureBusiness(handle.db);
  const caller: Caller = {
    userId: seeded.userId,
    role: "owner",
    channel: "desktop",
  };
  const audit = createAuditLog(handle.db);
  const book = new ProposalBook({
    committer: {
      async commit(request) {
        if (request.kind === "ledger_setup") {
          const ledgerRef = await commitSetup(
            handle.db,
            seeded.businessId,
            ledger ?? null,
            request.reference,
          );
          return { ledgerRef };
        }
        throw new Error(
          "This proposal is not posted to a ledger, so it cannot be committed.",
        );
      },
    },
    audit,
    policy: () => ({
      writesPaused: false,
      staffApproveMaxMinor: 0n,
      twoPersonRule: false,
    }),
  });
  async function createProposal(input: ProposalInput): Promise<ProposalRecord> {
    const created = await book.create({
      businessId: seeded.businessId,
      caller,
      kind: input.kind,
      input: { ...input.input, totalMinor: input.totalMinor.toString() },
      ledgerPayload: input.ledgerPayload,
      preview: input.preview,
      totalMinor: input.totalMinor,
    });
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
  }

  return {
    businessId: seeded.businessId,
    userId: seeded.userId,
    sql: handle,
    formatTotal(minor) {
      return formatZaMoney(minor);
    },
    createProposal,
    createSetupProposal() {
      const preview = {
        currency: zaPack.currency,
        taxCodes: zaPack.taxCodes().map((code) => code.code),
        accounts: zaPack.ledgerAccounts().map((account) => account.key),
      };
      return createProposal({
        kind: "ledger_setup",
        totalMinor: 0n,
        input: preview,
        ledgerPayload: preview,
        preview,
      });
    },
    async approveProposal(id, previewHash) {
      const current = await readRow(handle.db, id);
      if (current === null) {
        throw new ProposalError("NOT_FOUND", 404, "Proposal not found");
      }
      if (current.kind !== "ledger_setup") {
        const jobId = await beginCommitJob(handle, id);
        try {
          await holdCommitIfAsked();
          const approved = await approveLocally(
            handle.db,
            audit,
            current,
            previewHash,
            caller,
          );
          await finishCommitJob(handle, jobId, "done");
          return approved;
        } catch (error) {
          await finishCommitJob(handle, jobId, "failed");
          throw error;
        }
      }
      const jobId = await beginCommitJob(handle, id);
      let result: Awaited<ReturnType<ProposalBook["approve"]>>;
      try {
        await holdCommitIfAsked();
        result = await book.approve(id, previewHash, caller);
      } catch (error) {
        await finishCommitJob(handle, jobId, "failed");
        throw error;
      }
      await finishCommitJob(
        handle,
        jobId,
        result.status === "committed" ? "done" : "failed",
      );
      const saved = await readRow(handle.db, id);
      const minor = minorFrom(saved);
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
            kind: saved?.kind ?? "",
            error: null,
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
            kind: saved?.kind ?? "",
            error: result.error,
          };
        default: {
          const unreachable: never = result;
          throw new Error(`Unexpected approval result: ${String(unreachable)}`);
        }
      }
    },
    async listProposals() {
      const rows = await handle.db
        .select()
        .from(schema.proposals)
        .where(eq(schema.proposals.businessId, seeded.businessId));
      return rows.map((row) => rowToRecord(row));
    },
    async readProposal(id) {
      const row = await readRow(handle.db, id);
      if (row === null) {
        return null;
      }
      return rowToRecord(row);
    },
    async readMappings() {
      const rows = await handle.db
        .select()
        .from(schema.ledgerMappings)
        .where(eq(schema.ledgerMappings.businessId, seeded.businessId));
      return {
        taxRates: rows
          .filter((row) => row.kind === "tax_rate")
          .map((row) => ({ code: row.tallyhandKey, ledgerId: row.ledgerId })),
        accounts: rows
          .filter((row) => row.kind === "account")
          .map((row) => ({ key: row.tallyhandKey, ledgerId: row.ledgerId })),
      };
    },
    async readAudit() {
      return audit.read(seeded.businessId);
    },
    async close() {
      await handle.close();
    },
  };
}

const COMMIT_JOB = "proposal.commit";

/** True when no proposal commit job is queued or running. */
export async function commitsIdle(sql: Sql): Promise<boolean> {
  const rows = await sql.query(
    "select id from jobs where name = $1 and status in ('queued', 'active') limit 1",
    [COMMIT_JOB],
  );
  return rows.length === 0;
}

async function failInterruptedCommits(sql: Sql): Promise<void> {
  await sql.query(
    "update jobs set status = 'failed', last_error = $2, locked_at = null where name = $1 and status = 'active'",
    [COMMIT_JOB, "interrupted"],
  );
}

async function beginCommitJob(sql: Sql, proposalId: string): Promise<string> {
  const id = crypto.randomUUID();
  await sql.query(
    "insert into jobs (id, name, payload, status, locked_at) values ($1, $2, $3::jsonb, 'active', now())",
    [id, COMMIT_JOB, JSON.stringify({ proposalId })],
  );
  return id;
}

async function finishCommitJob(
  sql: Sql,
  id: string,
  status: "done" | "failed",
): Promise<void> {
  await sql.query(
    "update jobs set status = $2, locked_at = null where id = $1",
    [id, status],
  );
}

/** Test-only pause so an update can observe a commit that is still running. */
async function holdCommitIfAsked(): Promise<void> {
  const raw = process.env.LOCAL_COMMIT_HOLD_MS ?? "";
  const hold = Number(raw);
  if (!Number.isInteger(hold) || hold <= 0) {
    return;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, Math.min(hold, 5_000));
  });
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

/**
 * Records a local approval. No invoice is stored and no ledger ref is written.
 */
async function approveLocally(
  db: Database,
  audit: ReturnType<typeof createAuditLog>,
  row: Persisted,
  previewHash: string,
  caller: Caller,
): Promise<ProposalRecord> {
  if (row.status === "approved") {
    if (!hashesMatch(row.previewHash ?? "", previewHash)) {
      throw new ProposalError(
        "CONFLICT",
        409,
        "Preview hash does not match. Reload the proposal and approve again.",
      );
    }
    return rowToRecord(row);
  }
  if (row.status !== "pending") {
    throw new ProposalError(
      "NOT_PENDING",
      409,
      `Proposal is ${row.status} and cannot be changed`,
    );
  }
  if (!hashesMatch(row.previewHash ?? "", previewHash)) {
    throw new ProposalError(
      "CONFLICT",
      409,
      "Preview hash does not match. Reload the proposal and approve again.",
    );
  }
  await db
    .update(schema.proposals)
    .set({
      status: "approved",
      approvedBy: caller.userId,
      approvedAt: new Date(),
      approvalChannel: caller.channel,
      committedLedgerRef: null,
    })
    .where(eq(schema.proposals.id, row.id));
  await audit.append(
    {
      businessId: row.businessId,
      actorType: "user",
      actorId: caller.userId,
      channel: caller.channel,
      kind: "proposal.approved",
      targetType: "proposal",
      targetId: row.id,
      data: {
        previewHash: row.previewHash ?? "",
        channel: caller.channel,
      },
    },
    new Date().toISOString(),
  );
  const saved = await readRow(db, row.id);
  if (saved === null) {
    throw new ProposalError("NOT_FOUND", 404, "Proposal not found");
  }
  return rowToRecord(saved);
}

function hashesMatch(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  if (leftBytes.length !== rightBytes.length) {
    return false;
  }
  return timingSafeEqual(leftBytes, rightBytes);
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
    error: null,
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
    error: errorText(row.error),
  };
}

async function commitSetup(
  db: Database,
  businessId: string,
  ledger: LocalLedger | null,
  reference: string,
): Promise<string> {
  if (ledger === null || ledger.baseUrl.trim().length === 0) {
    throw new Error(LEDGER_NOT_CONNECTED);
  }
  if (ledger.apiKey.trim().length === 0) {
    throw new Error(
      "A ledger API key is required before the setup proposal can be approved.",
    );
  }
  const adapter = createBigcapitalLedger({
    baseUrl: ledger.baseUrl,
    apiKey: ledger.apiKey.trim(),
  });
  const seeded = await applyLedgerSetup(adapter, zaPack);
  const repositories = createRepositories(db);
  for (const [index, code] of zaPack.taxCodes().entries()) {
    const ledgerId = seeded.taxRateIds[index];
    if (ledgerId === undefined) {
      throw new Error("The ledger did not return a tax rate id");
    }
    await remember(repositories, businessId, "tax_rate", code.code, ledgerId);
    await repositories.taxCodes.setLedgerTaxRate(
      businessId,
      code.code,
      ledgerId,
    );
  }
  for (const [index, account] of zaPack.ledgerAccounts().entries()) {
    const ledgerId = seeded.accountIds[index];
    if (ledgerId === undefined) {
      throw new Error("The ledger did not return an account id");
    }
    await remember(repositories, businessId, "account", account.key, ledgerId);
  }
  return reference;
}

type Repositories = ReturnType<typeof createRepositories>;

async function remember(
  repositories: Repositories,
  businessId: string,
  kind: "tax_rate" | "account",
  tallyhandKey: string,
  ledgerId: string,
): Promise<void> {
  const current = await repositories.ledgerMappings.get(
    businessId,
    kind,
    tallyhandKey,
  );
  if (current !== null) {
    return;
  }
  await repositories.ledgerMappings.insert({
    businessId,
    kind,
    tallyhandKey,
    ledgerId,
  });
}

function errorText(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  if (value !== null && typeof value === "object" && "message" in value) {
    const message = value.message;
    if (typeof message === "string" && message.length > 0) {
      return message;
    }
  }
  return null;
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
