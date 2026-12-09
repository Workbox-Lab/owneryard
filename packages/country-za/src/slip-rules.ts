import { vatFromInclusive } from "@tallyhand/core";

import { zaPack } from "./pack.js";
import { TAX_CODES } from "./tax-codes.js";

/** Two minor units. The plan's slip VAT tolerance. */
const VAT_TOLERANCE_MINOR = 2n;

/** Above this inclusive total, a supplier VAT number is required to claim input tax. */
const FULL_INVOICE_MIN_MINOR = 500_000n;

const FUEL_WORDS = new Set(["fuel", "petrol", "diesel"]);

export type SlipReview = {
  code: "VAT_MISMATCH" | "FUEL_ZERO_RATED" | "SUPPLIER_VAT_REQUIRED";
  severity: "info" | "warn" | "block";
  message: string;
  taxCode?: string;
};

/**
 * South African slip checks. The rate and the fuel rule come from this pack.
 * The extractor does not know them.
 */
export function reviewSlip(input: {
  totalMinor: bigint;
  vatMinor: bigint | null;
  category: string | null;
  supplierVatNo: string | null;
}): SlipReview[] {
  const findings: SlipReview[] = [];
  const fuel = isFuel(input.category);
  if (fuel) {
    const code = TAX_CODES.find((item) => item.code === "IN-ZR")?.code;
    findings.push({
      code: "FUEL_ZERO_RATED",
      severity:
        input.vatMinor !== null && input.vatMinor !== 0n ? "warn" : "info",
      message: "Fuel levy goods are zero-rated.",
      ...(code !== undefined ? { taxCode: code } : {}),
    });
  } else {
    const rate = zaPack.vatRates().find((item) => item.id === "standard");
    if (rate !== undefined && input.vatMinor !== null) {
      const expected = vatFromInclusive(input.totalMinor, rate.rateBp);
      const delta =
        input.vatMinor > expected
          ? input.vatMinor - expected
          : expected - input.vatMinor;
      if (delta > VAT_TOLERANCE_MINOR) {
        findings.push({
          code: "VAT_MISMATCH",
          severity: "warn",
          message: "VAT does not match the standard rate on this total.",
        });
      }
    }
  }
  const vatNo = input.supplierVatNo?.trim() ?? "";
  if (input.totalMinor > FULL_INVOICE_MIN_MINOR && vatNo.length === 0) {
    findings.push({
      code: "SUPPLIER_VAT_REQUIRED",
      severity: "block",
      message:
        "A supplier VAT number is required above the full tax-invoice threshold.",
    });
  }
  return findings;
}

function isFuel(category: string | null): boolean {
  if (category === null) return false;
  const words = category.toLowerCase().split(/[^a-z]+/);
  return words.some((word) => FUEL_WORDS.has(word));
}
