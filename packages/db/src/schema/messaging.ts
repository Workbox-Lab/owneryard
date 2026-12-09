import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt } from "./columns.js";
import { businesses, users } from "./identity.js";

export const whatsappLinks = pgTable("whatsapp_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  phoneHash: text("phone_hash").notNull().unique(),
  phoneEnc: text("phone_enc").notNull(),
  verifiedAt: timestamp("verified_at", {
    withTimezone: true,
    mode: "date",
  }).notNull(),
  activeUntil: timestamp("active_until", { withTimezone: true, mode: "date" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
});

export const waLinkCodes = pgTable("wa_link_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  phoneE164Enc: text("phone_e164_enc").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", {
    withTimezone: true,
    mode: "date",
  }).notNull(),
  attempts: integer("attempts").notNull().default(0),
});

export const waMessages = pgTable("wa_messages", {
  wamid: text("wamid").primaryKey(),
  businessId: uuid("business_id").references(() => businesses.id),
  direction: text("direction").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull(),
  pricingCategory: text("pricing_category"),
  pricingType: text("pricing_type"),
  at: createdAt("at"),
});

export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  channel: text("channel").notNull(),
  title: text("title").notNull(),
  createdAt: createdAt(),
});

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id),
  role: text("role").notNull(),
  contentStored: jsonb("content_stored")
    .$type<Record<string, unknown>>()
    .notNull(),
  createdAt: createdAt(),
});

/** Channel card state. `message_id` is the channel id, not a messages row. */
export const waCardState = pgTable("wa_card_state", {
  messageId: text("message_id").primaryKey(),
  source: text("source").notNull(),
  state: jsonb("state").$type<Record<string, unknown>>().notNull(),
});
