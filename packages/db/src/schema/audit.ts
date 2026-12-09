import { sql } from "drizzle-orm";
import {
  bigserial,
  check,
  index,
  jsonb,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt } from "./columns.js";
import { businesses } from "./identity.js";

/**
 * Append-only. A Postgres trigger rejects UPDATE and DELETE.
 * `prev_hash` and `hash` are the per-business chain. The trigger blocks changes.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    at: createdAt("at"),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id").notNull(),
    channel: text("channel").notNull(),
    kind: text("kind").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
  },
  (table) => [
    index("audit_events_business_id_id").on(table.businessId, table.id),
    check(
      "audit_events_actor_type",
      sql`actor_type in ('user', 'system', 'agent')`,
    ),
  ],
);
