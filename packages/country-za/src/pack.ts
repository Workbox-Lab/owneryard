import { southAfricanProfiles } from "@tallyhand/bank-import";
import type { CountryPack } from "@tallyhand/core";

import { zaDeadlines } from "./deadlines.js";
import { payrollReturn } from "./emp201.js";
import { formatRand, parseRand, type MoneyFormat } from "./format.js";
import { INVOICE_RULES } from "./invoice-rules.js";
import { TAX_CODES } from "./tax-codes.js";
import { vatReturn } from "./vat201.js";

export { PackCapabilityError } from "./capability.js";

/** South Africa. Rand, 15% VAT, tax codes, and tax-invoice rules live here. */
export const zaPack: CountryPack = {
  code: "ZA",
  currency: "ZAR",
  vatRates() {
    return [
      { id: "standard", rateBp: 1500 },
      { id: "zero", rateBp: 0 },
    ];
  },
  taxCodes() {
    return TAX_CODES;
  },
  ledgerAccounts() {
    return [
      {
        key: "vat-output",
        name: "VAT Output (control)",
        code: "2200",
        type: "liability" as const,
        detailType: "tax-payable",
      },
      {
        key: "vat-input",
        name: "VAT Input (control)",
        code: "2210",
        type: "expense" as const,
        detailType: "expense",
      },
      {
        key: "vat-input-capital",
        name: "VAT Input – capital (control)",
        code: "2220",
        type: "expense" as const,
        detailType: "expense",
      },
      {
        key: "vat-payable",
        name: "VAT Payable/Refundable",
        code: "2230",
        type: "liability" as const,
        detailType: "tax-payable",
      },
    ];
  },
  invoiceRules() {
    return INVOICE_RULES;
  },
  returnDraft(kind) {
    switch (kind) {
      case "VAT":
        return vatReturn;
      case "PAYROLL":
        return payrollReturn;
      default: {
        const unexpected: never = kind;
        throw new Error(`Unknown return kind: ${String(unexpected)}`);
      }
    }
  },
  deadlines(business) {
    return zaDeadlines(business);
  },
  format: {
    money(minor: bigint, style: MoneyFormat = "cldr") {
      return formatRand(minor, style);
    },
    parseMoney(input: string) {
      return parseRand(input);
    },
  },
  bankProfiles() {
    return southAfricanProfiles.map((profile) => ({ id: profile.id }));
  },
};
