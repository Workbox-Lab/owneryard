import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";

import {
  claimJob,
  completeJob,
  enqueueJob,
  ensureJobsTable,
  type Sql,
} from "./pg.js";

const directories: string[] = [];

afterAll(async () => {
  await Promise.all(
    directories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

function adapter(client: PGlite): Sql {
  return {
    async query(text, params = []) {
      const result = await client.query(text, [...params]);
      return result.rows as Record<string, unknown>[];
    },
  };
}

describe("Postgres job table", () => {
  it("claims with skip locked and completes on PGlite", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tallyhand-jobs-"));
    directories.push(directory);
    const client = new PGlite(directory);
    const sql = adapter(client);
    try {
      await ensureJobsTable(sql);
      const first = await enqueueJob(sql, "noop", { n: 1 });
      const second = await enqueueJob(sql, "noop", { n: 2 });
      const claimed = await claimJob(sql);
      expect(claimed?.id).toBe(first);
      const other = await claimJob(sql);
      expect(other?.id).toBe(second);
      expect(await claimJob(sql)).toBeNull();
      await completeJob(sql, first);
      const rows = await sql.query("select status from jobs where id = $1", [
        first,
      ]);
      expect(rows[0]?.status).toBe("done");
    } finally {
      await client.close();
    }
  });
});
