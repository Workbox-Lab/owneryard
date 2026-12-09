import { describe, expect, it } from "vitest";

import { zaPack } from "./pack.js";

describe("ZA country pack", () => {
  it("identifies itself without making core know the currency", () => {
    expect(zaPack.code).toBe("ZA");
    expect(zaPack.currency).toBe("ZAR");
    expect(zaPack.vatRates().some((rate) => rate.rateBp === 1500)).toBe(true);
    expect(zaPack.taxCodes().map((code) => code.code)).toContain("IN-ZR");
    expect(zaPack.ledgerAccounts().map((account) => account.key)).toContain(
      "vat-output",
    );
    expect(zaPack.invoiceRules().length).toBeGreaterThan(0);
    expect(zaPack.format.parseMoney("R 9 775,00")).toBe(977500n);
  });

  it("leaves later pack methods for their own milestones", () => {
    expect(() => zaPack.returnDraft("VAT")).toThrow(/milestone/);
    expect(() => zaPack.deadlines({})).toThrow(/milestone/);
  });

  it("lists bank profile ids from the import data", () => {
    expect(zaPack.bankProfiles().map((profile) => profile.id)).toEqual([
      "fnb",
      "standard_bank",
      "absa",
      "nedbank",
      "capitec",
    ]);
  });
});
