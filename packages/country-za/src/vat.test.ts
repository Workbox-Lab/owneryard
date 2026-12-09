import { describe, expect, it } from "vitest";

import { rateBpFor, TAX_CODES } from "./tax-codes.js";
import { exclusiveLine, inclusiveVat } from "./vat.js";

describe("SA VAT", () => {
  it("prices 10 hours at R850 exclusive of standard VAT", () => {
    expect(
      exclusiveLine({
        quantity: 10n,
        unitMinor: 85000n,
        taxCode: "SR",
      }),
    ).toEqual({
      netMinor: 850000n,
      vatMinor: 127500n,
      totalMinor: 977500n,
    });
  });

  it("extracts VAT from an inclusive standard-rated amount", () => {
    expect(inclusiveVat(65000n, "SR")).toBe(8478n);
  });

  it("charges no VAT on a zero-rated input code", () => {
    expect(inclusiveVat(65000n, "IN-ZR")).toBe(0n);
  });

  it("uses the rate stored on each tax code", () => {
    for (const code of TAX_CODES) {
      expect(rateBpFor(code.code)).toBe(code.rateBp);
    }
  });
});
