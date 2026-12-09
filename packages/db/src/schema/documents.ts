import {
  bigint,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { businesses, users } from "./identity.js";
import { proposals } from "./proposals.js";

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  sha256: text("sha256").notNull(),
  mime: text("mime").notNull(),
  size: bigint("size", { mode: "bigint" }).notNull(),
  storageKey: text("storage_key").notNull(),
  encKeyId: text("enc_key_id").notNull(),
  source: text("source").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  extracted: jsonb("extracted").$type<Record<string, unknown>>(),
  extractionConfidence: jsonb("extraction_confidence").$type<
    Record<string, unknown>
  >(),
  linkedProposalId: uuid("linked_proposal_id").references(() => proposals.id),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
});
