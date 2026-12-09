import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt } from "./columns.js";
import { businesses, users } from "./identity.js";

export const proposals = pgTable(
  "proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    kind: text("kind").notNull(),
    version: integer("version").notNull(),
    parentId: uuid("parent_id"),
    status: text("status").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    channel: text("channel").notNull(),
    clientId: text("client_id"),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    ledgerPayload: jsonb("ledger_payload").$type<Record<string, unknown>>(),
    preview: jsonb("preview").$type<Record<string, unknown>>(),
    previewHash: text("preview_hash"),
    warnings: jsonb("warnings").$type<unknown[]>(),
    confidence: numeric("confidence", { precision: 5, scale: 4 }),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
    approvedBy: uuid("approved_by").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true, mode: "date" }),
    approvalChannel: text("approval_channel"),
    committedLedgerRef: jsonb("committed_ledger_ref").$type<
      Record<string, unknown>
    >(),
    error: jsonb("error").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: "proposals_parent_id_fk",
    }),
    check(
      "proposals_status",
      sql`status in ('pending', 'approved', 'committed', 'committed_with_mismatch', 'failed', 'superseded', 'rejected', 'expired', 'verified')`,
    ),
  ],
);
