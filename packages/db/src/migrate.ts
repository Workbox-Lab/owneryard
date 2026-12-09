import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

/** Apply migrations that have not run yet. */
export async function migrateUp(url: string): Promise<void> {
  const queryClient = postgres(url, { max: 1 });
  try {
    await migrate(drizzle(queryClient), { migrationsFolder });
  } finally {
    await queryClient.end();
  }
}

/** Reverse the schema migration, including the audit trigger. */
export async function migrateDown(url: string): Promise<void> {
  const queryClient = postgres(url, {
    max: 1,
    onnotice: () => undefined,
  });
  const script = readFileSync(
    new URL("../migrations/0000_schema.down.sql", import.meta.url),
    "utf8",
  );
  const statements = script
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  try {
    for (const statement of statements) {
      await queryClient.unsafe(statement);
    }
  } finally {
    await queryClient.end();
  }
}
