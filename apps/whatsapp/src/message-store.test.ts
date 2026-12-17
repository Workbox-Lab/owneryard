import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

import { migrateUp, openDatabase, type Database } from "@tallyhand/db";

import { postgresMessageStore } from "./message-store.js";

const databaseUrl = cardDatabaseUrl();

describe("postgres message store", () => {
  let db: Database;
  let close: () => Promise<void>;

  beforeAll(async () => {
    await ensureDatabase(databaseUrl);
    await migrateUp(databaseUrl);
    const opened = openDatabase(databaseUrl);
    db = opened.db;
    close = () => opened.close();
  });

  afterAll(async () => {
    await close();
  });

  it("saves and reloads card state", async () => {
    const store = postgresMessageStore(db);
    const ref = {
      platform: "whatsapp",
      conversationId: "27821234567",
      messageId: "local:m18-card",
    };
    await store.save(ref, {
      source: "root = Root([card])",
      state: { proposalId: "proposal-1", tap: "approve" },
    });
    expect(await store.get(ref)).toEqual({
      source: "root = Root([card])",
      state: { proposalId: "proposal-1", tap: "approve" },
    });
    await store.save(ref, {
      source: "root = Root([pick])",
      state: { proposalId: "proposal-1", field: "cat" },
    });
    expect(await store.get(ref)).toEqual({
      source: "root = Root([pick])",
      state: { proposalId: "proposal-1", field: "cat" },
    });
  });
});

/** A database the schema tests do not drop. */
function cardDatabaseUrl(): string {
  const base = new URL(
    process.env.DATABASE_URL ??
      "postgres://tallyhand:tallyhand@127.0.0.1:5432/tallyhand_test",
  );
  base.pathname = "/tallyhand_wa";
  return base.toString();
}

async function ensureDatabase(url: string): Promise<void> {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error("Unexpected database name");
  }
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = postgres(admin.toString(), { max: 1 });
  try {
    const existing = await sql`
      SELECT 1 FROM pg_database WHERE datname = ${name}
    `;
    if (existing.length === 0) {
      await sql.unsafe(`CREATE DATABASE ${name}`);
    }
  } finally {
    await sql.end();
  }
}
