import { vatFromExclusive, vatFromInclusive } from "@tallyhand/core";

import { rateBpFor, type TaxCode } from "./tax-codes.js";

/** Exclusive line: quantity × unit price, then VAT from the tax code's rate. */
export function exclusiveLine(input: {
  quantity: bigint;
  unitMinor: bigint;
  taxCode: TaxCode;
}): { netMinor: bigint; vatMinor: bigint; totalMinor: bigint } {
  if (typeof input.quantity !== "bigint") {
    throw new TypeError("quantity must be an integer");
  }
  const netMinor = input.quantity * input.unitMinor;
  const vatMinor = vatFromExclusive(netMinor, rateBpFor(input.taxCode));
  return { netMinor, vatMinor, totalMinor: netMinor + vatMinor };
}

/** VAT included in a gross amount, using the tax code's rate. */
export function inclusiveVat(grossMinor: bigint, taxCode: TaxCode): bigint {
  return vatFromInclusive(grossMinor, rateBpFor(taxCode));
}
