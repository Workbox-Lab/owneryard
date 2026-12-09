import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { businesses } from "./identity.js";
import { secrets } from "./secrets.js";

export const ledgerConnections = pgTable("ledger_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id")
    .notNull()
    .references(() => businesses.id),
  provider: text("provider").notNull(),
  baseUrl: text("base_url").notNull(),
  apiKeySecretId: uuid("api_key_secret_id").references(() => secrets.id),
  organizationId: text("organization_id").notNull(),
  status: text("status").notNull(),
  lastOkAt: timestamp("last_ok_at", { withTimezone: true, mode: "date" }),
});

export const ledgerMappings = pgTable(
  "ledger_mappings",
  {
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    kind: text("kind").notNull(),
    tallyhandKey: text("tallyhand_key").notNull(),
    ledgerId: text("ledger_id").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.businessId, table.kind, table.tallyhandKey],
    }),
    check(
      "ledger_mappings_kind",
      sql`kind in ('tax_rate', 'account', 'bank_account')`,
    ),
  ],
);

/** Tax codes copied from a country pack. The code string is not fixed here. */
export const taxCodes = pgTable(
  "tax_codes",
  {
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id),
    code: text("code").notNull(),
    direction: text("direction").notNull(),
    rateBp: integer("rate_bp").notNull(),
    returnField: text("return_field"),
    ledgerTaxRateId: text("ledger_tax_rate_id"),
  },
  (table) => [
    primaryKey({ columns: [table.businessId, table.code] }),
    check("tax_codes_direction", sql`direction in ('output', 'input')`),
    check("tax_codes_rate_bp", sql`rate_bp between 0 and 10000`),
  ],
);
