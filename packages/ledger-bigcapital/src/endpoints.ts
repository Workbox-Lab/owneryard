import type { paths } from "./generated/bigcapital.js";

/** A path that exists in the pinned OpenAPI schema. */
function path<T extends keyof paths>(value: T): T {
  return value;
}

/**
 * Endpoints this adapter calls. Each one is a key of the generated schema,
 * so a path that is not in the pinned OpenAPI file fails typecheck.
 */
export const endpoints = {
  organizationCurrent: path("/api/organization/current"),
  accounts: path("/api/accounts"),
  accountTypes: path("/api/accounts/types"),
  taxRates: path("/api/tax-rates"),
  customers: path("/api/customers"),
  saleInvoices: path("/api/sale-invoices"),
  paymentsReceived: path("/api/payments-received"),
  expenses: path("/api/expenses"),
  vendors: path("/api/vendors"),
  branches: path("/api/branches"),
  profitLoss: path("/api/reports/profit-loss-sheet"),
  cashFlow: path("/api/reports/cashflow-statement"),
  balanceSheet: path("/api/reports/balance-sheet"),
  receivableAging: path("/api/reports/receivable-aging-summary"),
  salesTax: path("/api/reports/sales-tax-liability-summary"),
  locking: path("/api/transactions-locking"),
  lock: path("/api/transactions-locking/lock"),
  uncategorized: path("/api/banking/uncategorized/accounts/{accountId}"),
  categorize: path("/api/banking/categorize"),
  match: path("/api/banking/matching/match"),
  reconciliations: path("/api/banking/reconciliations"),
  attachments: path("/api/attachments"),
  importFile: path("/api/import/file"),
  importMapping: path("/api/import/{import_id}/mapping"),
  importPreview: path("/api/import/{import_id}/preview"),
  importCommit: path("/api/import/{import_id}/import"),
} as const;

export function expand(
  template: keyof paths,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{([^}]+)\}/g, (_match, key: string) => {
    const value = values[key];
    if (value === undefined) {
      throw new Error(`Missing path value ${key}`);
    }
    return encodeURIComponent(value);
  });
}
