import { bigint, timestamp } from "drizzle-orm/pg-core";

/** Integer minor units of the business currency. Never a float. */
export function minor(name: string) {
  return bigint(name, { mode: "bigint" });
}

export function createdAt(name = "created_at") {
  return timestamp(name, { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow();
}
