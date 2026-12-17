import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { zaPack } from "@tallyhand/country-za";

import { openDatabase } from "./client.js";
import { migrateDown, migrateUp } from "./migrate.js";
import { createRepositories } from "./repositories.js";
import {
  fictionalDemoBusiness,
  seedBusiness,
  seedDemoBusiness,
} from "./seed.js";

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

const otherPack = {
  code: "ZZ",
  currency: "XXX",
  taxCodes: () => [
    {
      code: "STD",
      name: "Standard",
      direction: "output" as const,
      rateBp: 1600,
      returnField: "out",
    },
  ],
};

describe("migrations", () => {
  afterAll(async () => {
    await migrateDown(databaseUrl);
  });

  it("migrates up, stores pack data as minor units, and migrates down", async () => {
    await migrateDown(databaseUrl);
    await migrateUp(databaseUrl);

    const database = openDatabase(databaseUrl);
    try {
      const repos = createRepositories(database.db);
      const seeded = await seedBusiness(database.db, {
        pack: otherPack,
        businessName: "Other Books",
        timezone: "UTC",
        staffApproveMaxMinor: 100n,
        stepUpMinor: 200n,
        owner: { email: "other@example.com", name: "Other" },
      });
      const business = await repos.businesses.getById(seeded.businessId);
      expect(business?.currency).toBe("XXX");
      expect(business?.staffApproveMaxMinor).toBe(100n);

      const code = await repos.taxCodes.get(seeded.businessId, "STD");
      expect(code?.rateBp).toBe(1600);
      expect(
        await repos.taxCodes.get("00000000-0000-0000-0000-000000000000", "STD"),
      ).toBeNull();

      const launched = await seedBusiness(database.db, {
        pack: zaPack,
        businessName: "Signage Co",
        timezone: "Africa/Johannesburg",
        staffApproveMaxMinor: 500_000n,
        stepUpMinor: 5_000_000n,
        owner: { email: "owner@example.com", name: "Owner" },
      });
      const demo = await seedDemoBusiness(database.db, zaPack);
      const demoBusiness = await repos.businesses.getById(demo.businessId);
      expect(demo.created).toBe(true);
      expect(demoBusiness?.name).toBe(fictionalDemoBusiness.businessName);
      expect(demoBusiness?.legalName).toBe(fictionalDemoBusiness.legalName);
      expect(demoBusiness?.vatNumber).toBe(fictionalDemoBusiness.vatNumber);
      expect(demoBusiness?.vatCategory).toBe(fictionalDemoBusiness.vatCategory);
      expect(demoBusiness?.currency).toBe(zaPack.currency);
      const staff = await repos.users.getByEmail(
        fictionalDemoBusiness.staff.email,
      );
      const accountant = await repos.users.getByEmail(
        fictionalDemoBusiness.accountant.email,
      );
      if (staff === null || accountant === null) {
        throw new Error("Demo members were not inserted");
      }
      expect(
        (await repos.memberships.get(staff.id, demo.businessId))?.role,
      ).toBe("staff");
      expect(
        (await repos.memberships.get(accountant.id, demo.businessId))?.role,
      ).toBe("accountant");
      const again = await seedDemoBusiness(database.db, zaPack);
      expect(again.created).toBe(false);
      expect(again.businessId).toBe(demo.businessId);

      const launchedCodes = await repos.taxCodes.list(launched.businessId);
      expect(launchedCodes.map((row) => row.code).sort()).toEqual(
        zaPack
          .taxCodes()
          .map((row) => row.code)
          .sort(),
      );

      const columnType = await database.db.execute<{ data_type: string }>(
        sql`select data_type from information_schema.columns
            where table_name = 'bank_lines' and column_name = 'amount_minor'`,
      );
      expect(columnType[0]?.data_type).toBe("bigint");

      const checks = await database.db.execute<{ definition: string }>(
        sql`select pg_get_constraintdef(oid) as definition
            from pg_constraint
            where contype = 'c'`,
      );
      const definitions = checks.map((row) => row.definition).join("\n");
      expect(definitions).not.toMatch(/\bZAR\b|\bSR\b|15%/);

      const event = await repos.audit.append({
        businessId: seeded.businessId,
        actorType: "user",
        actorId: seeded.userId,
        channel: "web",
        kind: "settings.changed",
        targetType: "business",
        targetId: seeded.businessId,
        data: { field: "name" },
        prevHash: "genesis",
        hash: "first",
      });
      expect(event.id).toBe(1n);
      await expect(
        database.db.execute(sql`update audit_events set kind = 'tampered'`),
      ).rejects.toSatisfy(hasAppendOnlyCause);
      await expect(
        database.db.execute(sql`delete from audit_events`),
      ).rejects.toSatisfy(hasAppendOnlyCause);
    } finally {
      await database.close();
    }

    await migrateDown(databaseUrl);
    const queryClient = postgres(databaseUrl, { max: 1 });
    try {
      const rows = await queryClient<{ present: string | null }[]>`
        select to_regclass('public.audit_events') as present
      `;
      expect(rows[0]?.present).toBeNull();
    } finally {
      await queryClient.end();
    }

    await migrateUp(databaseUrl);
    const again = postgres(databaseUrl, { max: 1 });
    try {
      const rows = await again<{ present: string | null }[]>`
        select to_regclass('public.audit_events') as present
      `;
      expect(rows[0]?.present).toBe("audit_events");
    } finally {
      await again.end();
    }
  });
});
