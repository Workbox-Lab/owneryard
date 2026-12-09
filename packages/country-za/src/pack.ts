import type { CountryPack, ReturnKind } from "@tallyhand/core";

import { formatRand, parseRand, type MoneyFormat } from "./format.js";
import { INVOICE_RULES } from "./invoice-rules.js";
import { TAX_CODES } from "./tax-codes.js";

/** Raised for pack methods that belong to a later milestone. */
export class PackCapabilityError extends Error {
  constructor(capability: string) {
    super(`${capability} is not part of this milestone`);
    this.name = "PackCapabilityError";
  }
}

function notReady(kind: ReturnKind): never {
  switch (kind) {
    case "VAT":
    case "PAYROLL":
      throw new PackCapabilityError(kind);
    default: {
      const unexpected: never = kind;
      throw new Error(`Unknown return kind: ${String(unexpected)}`);
    }
  }
}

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
  invoiceRules() {
    return INVOICE_RULES;
  },
  returnDraft(kind) {
    return notReady(kind);
  },
  deadlines(business) {
    throw new PackCapabilityError(
      `deadlines (${Object.keys(business).length} business fields)`,
    );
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
    throw new PackCapabilityError("bankProfiles");
  },
};
