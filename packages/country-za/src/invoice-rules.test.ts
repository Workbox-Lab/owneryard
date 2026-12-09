import { describe, expect, it } from "vitest";

import { checkSalesInvoice, type SalesInvoiceDraft } from "./invoice-rules.js";

function fullDraft(
  overrides: Partial<SalesInvoiceDraft> = {},
): SalesInvoiceDraft {
  return {
    title: "Tax Invoice",
    supplierName: "Signage Co",
    supplierAddress: "1 Main Road, Johannesburg",
    supplierVatNumber: "4123456789",
    recipientName: "Acme",
    recipientAddress: "2 Loop Street, Cape Town",
    recipientVatNumber: "",
    recipientIsVendor: false,
    serialNumber: "INV-1",
    invoiceDate: "2026-03-10",
    supplyDate: "2026-03-01",
    lines: [{ description: "Consulting", quantity: "10" }],
    netMinor: 850000n,
    vatMinor: 127500n,
    totalMinor: 977500n,
    zeroRated: false,
    ...overrides,
  };
}

describe("SA sales invoice rules", () => {
  it("accepts a complete tax invoice", () => {
    expect(checkSalesInvoice(fullDraft())).toEqual([]);
  });

  it("does not require a tax invoice at or below R50", () => {
    expect(
      checkSalesInvoice(
        fullDraft({
          title: "",
          totalMinor: 5000n,
          netMinor: 4348n,
          vatMinor: 652n,
        }),
      ),
    ).toEqual([]);
  });

  it("allows an abridged invoice between R50 and R5 000", () => {
    expect(
      checkSalesInvoice(
        fullDraft({
          title: "Receipt",
          recipientAddress: "",
          totalMinor: 100000n,
          netMinor: 86957n,
          vatMinor: 13043n,
        }),
      ),
    ).toEqual([]);
  });

  it("blocks a full invoice whose title is not Tax Invoice", () => {
    const findings = checkSalesInvoice(fullDraft({ title: "Invoice" }));
    expect(findings.some((finding) => finding.ruleId === "title")).toBe(true);
  });

  it("requires the recipient VAT number for a vendor above R5 000", () => {
    const findings = checkSalesInvoice(
      fullDraft({ recipientIsVendor: true, recipientVatNumber: "" }),
    );
    expect(findings.some((finding) => finding.ruleId === "recipient-vat")).toBe(
      true,
    );
  });

  it("still requires a full invoice for zero-rated supplies under R5 000", () => {
    const findings = checkSalesInvoice(
      fullDraft({
        title: "",
        zeroRated: true,
        totalMinor: 10000n,
        netMinor: 10000n,
        vatMinor: 0n,
      }),
    );
    expect(findings.some((finding) => finding.ruleId === "title")).toBe(true);
  });

  it("warns when the invoice is issued more than 21 days after supply", () => {
    const findings = checkSalesInvoice(
      fullDraft({ supplyDate: "2026-01-01", invoiceDate: "2026-01-23" }),
    );
    expect(findings).toEqual([
      expect.objectContaining({
        ruleId: "issue-within-21-days",
        severity: "warn",
      }),
    ]);
  });
});
