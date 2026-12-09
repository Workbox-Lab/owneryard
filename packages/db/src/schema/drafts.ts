import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt } from "./columns.js";
import { businesses, users } from "./identity.js";
import { taxCodes } from "./ledger.js";
import { proposals } from "./proposals.js";

export const categorisationRules = pgTable(
  "categorisation_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    match: jsonb("match").$type<Record<string, unknown>>().notNull(),
    accountId: text("account_id").notNull(),
    taxCode: text("tax_code").notNull(),
    priority: integer("priority").notNull(),
    createdFromProposalId: uuid("created_from_proposal_id").references(
      () => proposals.id,
    ),
    hits: integer("hits").notNull().default(0),
  },
  (table) => [
    foreignKey({
      columns: [table.businessId, table.taxCode],
      foreignColumns: [taxCodes.businessId, taxCodes.code],
      name: "categorisation_rules_tax_code_fk",
    }),
  ],
);

export const vatDrafts = pgTable(
  "vat_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    version: integer("version").notNull(),
    fields: jsonb("fields").$type<Record<string, unknown>>().notNull(),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
    blockers: jsonb("blockers").$type<unknown[]>().notNull(),
    adjustments: jsonb("adjustments")
      .$type<Record<string, unknown>>()
      .notNull(),
    hash: text("hash").notNull(),
    status: text("status").notNull(),
    filingReference: text("filing_reference"),
    filedOn: date("filed_on", { mode: "string" }),
  },
  () => [check("vat_drafts_status", sql`status in ('draft', 'filed')`)],
);

/** Payroll return draft. The country pack fills `inputs` and `totals`. */
export const emp201Drafts = pgTable("emp201_drafts", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  month: text("month").notNull(),
  inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull(),
  totals: jsonb("totals").$type<Record<string, unknown>>().notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  status: text("status").notNull(),
});

export const notes = pgTable("notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  authorId: uuid("author_id")
    .notNull()
    .references(() => users.id),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  text: text("text").notNull(),
  createdAt: createdAt(),
});
