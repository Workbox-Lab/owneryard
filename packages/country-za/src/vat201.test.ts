import { describe, expect, it } from "vitest";

import { zaPack } from "./pack.js";
import { draftVat201, vatReturn } from "./vat201.js";

const PERIOD = { periodStart: "2026-03-01", periodEnd: "2026-03-31" };

function amount(draft: ReturnType<typeof draftVat201>, id: string): bigint {
  const field = draft.fields.find((item) => item.id === id);
  if (field === undefined) {
    throw new Error(`missing field ${id}`);
  }
  return field.amountMinor;
}

describe("VAT201 draft", () => {
  it("matches the hand-computed invoice-basis fixture", () => {
    const draft = draftVat201({
      ...PERIOD,
      lines: [
        { taxCode: "SR", invoiceDate: "2026-03-02", grossMinor: 115_000n },
        {
          taxCode: "SR-CAP",
          invoiceDate: "2026-03-03",
          grossMinor: 230_000n,
        },
        { taxCode: "ZR", invoiceDate: "2026-03-04", grossMinor: 50_000n },
        { taxCode: "ZR-EXP", invoiceDate: "2026-03-05", grossMinor: 20_000n },
        { taxCode: "EX", invoiceDate: "2026-03-06", grossMinor: 10_000n },
        { taxCode: "NS", invoiceDate: "2026-03-07", grossMinor: 4_000n },
        {
          taxCode: "IN-CAP",
          invoiceDate: "2026-03-08",
          grossMinor: 1_150_000n,
          vatMinor: 150_000n,
          evidence: "full",
          supplierVatNumber: "4123456789",
        },
        {
          taxCode: "IN-CAP",
          invoiceDate: "2026-03-09",
          grossMinor: 4_600n,
          vatMinor: 600n,
          evidence: "till",
        },
        {
          taxCode: "IN-SR",
          invoiceDate: "2026-03-10",
          grossMinor: 690_000n,
          vatMinor: 90_000n,
          evidence: "full",
          supplierVatNumber: "4987654321",
        },
        {
          taxCode: "IN-SR",
          invoiceDate: "2026-03-11",
          grossMinor: 115_000n,
          vatMinor: 15_000n,
          evidence: "abridged",
        },
        {
          taxCode: "IN-SR",
          invoiceDate: "2026-03-12",
          grossMinor: 690_000n,
          vatMinor: 90_000n,
          evidence: "full",
        },
        {
          taxCode: "IN-SR",
          invoiceDate: "2026-03-13",
          grossMinor: 115_000n,
          vatMinor: 15_000n,
          evidence: "till",
        },
        {
          taxCode: "IN-SR",
          invoiceDate: "2026-03-14",
          grossMinor: 4_600n,
          vatMinor: 600n,
          evidence: "none",
        },
        {
          taxCode: "IN-CAP",
          invoiceDate: "2026-03-15",
          grossMinor: 1_150_000n,
          vatMinor: 150_000n,
          evidence: "abridged",
          supplierVatNumber: "4123456789",
        },
        {
          taxCode: "SR",
          invoiceDate: "2026-02-28",
          grossMinor: 115_000n,
        },
        {
          taxCode: "IN-ZR",
          invoiceDate: "2026-03-16",
          grossMinor: 100_000n,
          vatMinor: 5_000n,
          evidence: "full",
          supplierVatNumber: "4123456789",
        },
      ],
      manual: {
        "9": 5_000n,
        "10": 999n,
        "11": 1_000n,
        "12": 2_000n,
        "14A": 3_000n,
        "16": 4_000n,
      },
    });

    // Field 4 = 115000 × 15/115 = 15000. Field 4A = 230000 × 15/115 = 30000.
    // Field 13 = 4 + 4A + 9 + 11 + 12. Field 10 is not part of that sum.
    // Field 14 = 150000 + 600. Field 15 = 90000 + 15000.
    // Field 19 = 14 + 14A + 15 + 16. Field 20 = 13 − 19.
    expect(draft.fields.map((field) => [field.id, field.amountMinor])).toEqual([
      ["1", 115_000n],
      ["1A", 230_000n],
      ["2", 50_000n],
      ["2A", 20_000n],
      ["3", 14_000n],
      ["4", 15_000n],
      ["4A", 30_000n],
      ["9", 5_000n],
      ["10", 999n],
      ["11", 1_000n],
      ["12", 2_000n],
      ["13", 53_000n],
      ["14", 150_600n],
      ["14A", 3_000n],
      ["15", 105_000n],
      ["15A", 0n],
      ["16", 4_000n],
      ["17", 0n],
      ["18", 0n],
      ["19", 262_600n],
      ["20", -209_600n],
    ]);
    expect(draft.basis).toBe("invoice");
    expect(draft.status).toBe("draft");
    expect(draft.outsidePeriod).toBe(1);
    expect(draft.blockers.map((blocker) => blocker.code)).toEqual([
      "SUPPLIER_VAT_REQUIRED",
      "ABRIDGED_TAX_INVOICE_REQUIRED",
      "TILL_SLIP_REQUIRED",
      "FULL_TAX_INVOICE_REQUIRED",
    ]);
    expect(draft.warnings).toEqual([
      "Input code IN-ZR does not claim VAT. The amount was left off fields 14 and 15.",
      "Fields 5–9 (accommodation) are not calculated in v0. Field 9 was entered by hand and is included in field 13.",
    ]);
    expect(amount(draft, "13")).toBe(
      amount(draft, "4") +
        amount(draft, "4A") +
        amount(draft, "9") +
        amount(draft, "11") +
        amount(draft, "12"),
    );
    expect(draft.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(draftVat201({ ...PERIOD, lines: [] }).hash).not.toBe(draft.hash);
  });

  it("applies the standard fraction to the summed gross, not each line", () => {
    const draft = draftVat201({
      ...PERIOD,
      lines: [
        { taxCode: "SR", invoiceDate: "2026-03-01", grossMinor: 50n },
        { taxCode: "SR", invoiceDate: "2026-03-02", grossMinor: 50n },
      ],
    });
    expect(amount(draft, "1")).toBe(100n);
    expect(amount(draft, "4")).toBe(13n);
  });

  it("is the VAT drafter on the country pack", () => {
    expect(zaPack.returnDraft("VAT")).toBe(vatReturn);
  });
});
