import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema/index.js";

/** Open a Postgres connection. Call `close` when the caller is finished. */
export function openDatabase(url: string) {
  const queryClient = postgres(url, { max: 1 });
  const db = drizzle(queryClient, { schema });
  return {
    db,
    async close(): Promise<void> {
      await queryClient.end();
    },
  };
}

export type Database = ReturnType<typeof openDatabase>["db"];
