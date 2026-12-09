import { jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { businesses } from "./identity.js";
import { secrets } from "./secrets.js";

export const modelSettings = pgTable(
  "model_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").references(() => businesses.id),
    role: text("role").notNull(),
    provider: text("provider").notNull(),
    baseUrl: text("base_url").notNull(),
    model: text("model").notNull(),
    apiKeySecretId: uuid("api_key_secret_id").references(() => secrets.id),
    capabilities: jsonb("capabilities")
      .$type<Record<string, unknown>>()
      .notNull(),
  },
  (table) => [
    unique("model_settings_scope")
      .on(table.businessId, table.role)
      .nullsNotDistinct(),
  ],
);
