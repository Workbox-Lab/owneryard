import { describe, expect, it } from "vitest";

import { reviewSlip } from "./slip-rules.js";
import { inclusiveVat } from "./vat.js";

describe("ZA slip rules", () => {
  it("accepts VAT that matches the pack rate, within two minor units", () => {
    const totalMinor = 11_500n;
    const vatMinor = inclusiveVat(totalMinor, "IN-SR");
    expect(
      reviewSlip({
        totalMinor,
        vatMinor,
        category: "hardware",
        supplierVatNo: "4000000000",
      }),
    ).toEqual([]);
    expect(
      reviewSlip({
        totalMinor,
        vatMinor: vatMinor + 2n,
        category: "hardware",
        supplierVatNo: "4000000000",
      }),
    ).toEqual([]);
    expect(
      reviewSlip({
        totalMinor,
        vatMinor: vatMinor + 3n,
        category: "hardware",
        supplierVatNo: "4000000000",
      }).map((finding) => finding.code),
    ).toEqual(["VAT_MISMATCH"]);
  });

  it("zero-rates fuel and still requires a VAT number on a large slip", () => {
    const fuel = reviewSlip({
      totalMinor: 65_000n,
      vatMinor: 0n,
      category: "Fuel",
      supplierVatNo: "4000000000",
    });
    expect(fuel).toEqual([
      {
        code: "FUEL_ZERO_RATED",
        severity: "info",
        message: "Fuel levy goods are zero-rated.",
        taxCode: "IN-ZR",
      },
    ]);
    const claimed = reviewSlip({
      totalMinor: 65_000n,
      vatMinor: 1_000n,
      category: "diesel",
      supplierVatNo: null,
    });
    expect(claimed.map((finding) => finding.code)).toEqual(["FUEL_ZERO_RATED"]);
    expect(claimed[0]?.severity).toBe("warn");

    const large = reviewSlip({
      totalMinor: 500_001n,
      vatMinor: 0n,
      category: "fuel",
      supplierVatNo: "  ",
    });
    expect(large.map((finding) => finding.code)).toEqual([
      "FUEL_ZERO_RATED",
      "SUPPLIER_VAT_REQUIRED",
    ]);
    expect(
      reviewSlip({
        totalMinor: 500_000n,
        vatMinor: 0n,
        category: "fuel",
        supplierVatNo: null,
      }).some((finding) => finding.code === "SUPPLIER_VAT_REQUIRED"),
    ).toBe(false);
  });
});
