import { ProposalBook, type Caller } from "@tallyhand/core";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { createAuditLog } from "./audit-log.js";
import { openDatabase } from "./client.js";
import { migrateDown, migrateUp } from "./migrate.js";
import { seedBusiness } from "./seed.js";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgres://tallyhand:tallyhand@127.0.0.1:5432/tallyhand_test";

function hasAppendOnlyCause(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (current.message.includes("append-only")) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

const owner: Caller = {
  userId: "00000000-0000-0000-0000-000000000001",
  role: "owner",
  channel: "web",
};

describe("audit chain in Postgres", () => {
  afterAll(async () => {
    await migrateDown(databaseUrl);
  });

  it("flags a tampered row and rejects update or delete", async () => {
    await migrateDown(databaseUrl);
    await migrateUp(databaseUrl);
    const database = openDatabase(databaseUrl);
    try {
      const seeded = await seedBusiness(database.db, {
        pack: {
          code: "ZZ",
          currency: "XXX",
          taxCodes: () => [],
        },
        businessName: "Other Books",
        timezone: "UTC",
        staffApproveMaxMinor: 1_000n,
        stepUpMinor: 2_000n,
        owner: { email: "owner@example.com", name: "Owner" },
      });
      owner.userId = seeded.userId;
      const calls: string[] = [];
      const audit = createAuditLog(database.db);
      const book = new ProposalBook({
        committer: {
          async commit(request) {
            calls.push(request.reference);
            return { ledgerRef: `ref-${request.reference}` };
          },
        },
        audit,
        policy: () => ({
          writesPaused: false,
          staffApproveMaxMinor: 1_000n,
          twoPersonRule: false,
        }),
        now: () => new Date("2026-03-01T00:00:00.000Z"),
      });
      const created = await book.create({
        businessId: seeded.businessId,
        caller: owner,
        kind: "create_invoice",
        input: {},
        ledgerPayload: { line: "work" },
        preview: { totalMinor: "100" },
        totalMinor: 100n,
      });
      expect(calls).toHaveLength(0);
      await book.approve(created.id, created.previewHash, owner);
      expect(calls).toEqual([created.reference]);

      const before = await audit.read(seeded.businessId);
      expect(before.chainValid).toBe(true);
      expect(before.events.length).toBeGreaterThan(1);

      await expect(
        database.db.execute(sql`update audit_events set kind = 'tampered'`),
      ).rejects.toSatisfy(hasAppendOnlyCause);
      await expect(
        database.db.execute(sql`delete from audit_events`),
      ).rejects.toSatisfy(hasAppendOnlyCause);

      await database.db.execute(
        sql`alter table audit_events disable trigger audit_events_append_only`,
      );
      await database.db.execute(
        sql`update audit_events set data = '{"tampered":true}'::jsonb where business_id = ${seeded.businessId}`,
      );
      await database.db.execute(
        sql`alter table audit_events enable trigger audit_events_append_only`,
      );

      const after = await audit.read(seeded.businessId);
      expect(after.chainValid).toBe(false);
    } finally {
      await database.close();
    }
  });
});
