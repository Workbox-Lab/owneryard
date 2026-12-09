import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { createdAt } from "./columns.js";
import { businesses } from "./identity.js";

export const secrets = pgTable("secrets", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").references(() => businesses.id),
  kind: text("kind").notNull(),
  ciphertext: text("ciphertext").notNull(),
  nonce: text("nonce").notNull(),
  keyVersion: integer("key_version").notNull(),
  createdAt: createdAt(),
  rotatedAt: timestamp("rotated_at", { withTimezone: true, mode: "date" }),
});
