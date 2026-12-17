import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";

import type { Database } from "./client.js";
import * as schema from "./schema/index.js";

const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

export type PgliteHandle = {
  db: Database;
  query(
    text: string,
    params?: readonly unknown[],
  ): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
};

/**
 * Opens a PGlite database in `dataDir`. The same directory keeps the data
 * across process restarts. Call `close` before opening it again.
 */
export async function openPglite(dataDir: string): Promise<PgliteHandle> {
  const client = new PGlite(dataDir);
  const orm = drizzle(client, { schema });
  return {
    db: orm as unknown as Database,
    async query(text, params = []) {
      const result = await client.query(text, [...params]);
      return result.rows as Record<string, unknown>[];
    },
    async close() {
      await client.close();
    },
  };
}

/** Applies the shared SQL migrations to a PGlite directory. */
export async function migratePglite(dataDir: string): Promise<void> {
  const client = new PGlite(dataDir);
  try {
    await migrate(drizzle(client, { schema }), { migrationsFolder });
  } finally {
    await client.close();
  }
}
