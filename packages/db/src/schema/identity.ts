import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt, minor } from "./columns.js";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

/**
 * One business. `country` and `currency` name a country pack.
 * Money limits are integer minor units of `currency`.
 */
export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    vatNumber: text("vat_number"),
    country: text("country").notNull(),
    currency: text("currency").notNull(),
    vatCategory: text("vat_category"),
    vatBasis: text("vat_basis").notNull().default("invoice"),
    timezone: text("timezone").notNull(),
    moneyFormat: text("money_format").notNull().default("cldr"),
    writesPaused: boolean("writes_paused").notNull().default(false),
    staffApproveMaxMinor: minor("staff_approve_max_minor").notNull(),
    stepUpMinor: minor("step_up_minor").notNull(),
    twoPersonRule: boolean("two_person_rule").notNull().default(false),
    agentApprovalMode: text("agent_approval_mode")
      .notNull()
      .default("out_of_band"),
    createdAt: createdAt(),
  },
  () => [
    check(
      "businesses_agent_approval_mode",
      sql`agent_approval_mode in ('out_of_band', 'elicitation', 'mcp_app')`,
    ),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    role: text("role").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.businessId] }),
    check("memberships_role", sql`role in ('owner', 'staff', 'accountant')`),
  ],
);
