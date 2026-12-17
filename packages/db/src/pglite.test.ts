import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { migratePglite, openPglite } from "./pglite.js";
import { seedBusiness } from "./seed.js";

const directories: string[] = [];

afterAll(async () => {
  await Promise.all(
    directories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("PGlite driver", () => {
  it("migrates, seeds, and keeps a row after the process reopens the directory", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tallyhand-pglite-"));
    directories.push(directory);
    await migratePglite(directory);
    const first = await openPglite(directory);
    const seeded = await seedBusiness(first.db, {
      pack: { code: "ZZ", currency: "XXX", taxCodes: () => [] },
      businessName: "Local books",
      timezone: "UTC",
      staffApproveMaxMinor: 0n,
      stepUpMinor: 0n,
      owner: { email: "owner@example.com", name: "Owner" },
    });
    await first.close();

    const second = await openPglite(directory);
    try {
      const rows = await second.query(
        "select id from businesses where id = $1",
        [seeded.businessId],
      );
      expect(rows).toHaveLength(1);
    } finally {
      await second.close();
    }
  });
});
