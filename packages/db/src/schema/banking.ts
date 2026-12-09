import {
  date,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { minor } from "./columns.js";
import { documents } from "./documents.js";
import { businesses } from "./identity.js";
import { proposals } from "./proposals.js";

export const bankAccounts = pgTable("bank_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  ledgerAccountId: text("ledger_account_id").notNull(),
  bank: text("bank").notNull(),
  mask: text("mask").notNull(),
  currency: text("currency").notNull(),
});

export const bankImports = pgTable("bank_imports", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  bankAccountId: uuid("bank_account_id")
    .notNull()
    .references(() => bankAccounts.id),
  documentId: uuid("document_id")
    .notNull()
    .references(() => documents.id),
  profile: text("profile").notNull(),
  linesTotal: integer("lines_total").notNull(),
  linesNew: integer("lines_new").notNull(),
  linesDup: integer("lines_dup").notNull(),
  openingMinor: minor("opening_minor"),
  closingMinor: minor("closing_minor"),
  proposalId: uuid("proposal_id").references(() => proposals.id),
});

export const bankLines = pgTable(
  "bank_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    bankAccountId: uuid("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id),
    importId: uuid("import_id")
      .notNull()
      .references(() => bankImports.id),
    date: date("date", { mode: "string" }).notNull(),
    amountMinor: minor("amount_minor").notNull(),
    descriptionRaw: text("description_raw").notNull(),
    descriptionNorm: text("description_norm").notNull(),
    balanceMinor: minor("balance_minor"),
    fingerprint: text("fingerprint").notNull(),
    ledgerUncategorizedId: text("ledger_uncategorized_id"),
    status: text("status").notNull(),
  },
  (table) => [
    unique("bank_lines_fingerprint").on(
      table.businessId,
      table.bankAccountId,
      table.fingerprint,
    ),
  ],
);
