import type { PackRule } from "@tallyhand/core";

/** At or below this, no tax invoice is required. R50. */
export const NO_TAX_INVOICE_AT_OR_BELOW = 5_000n;
/** Above this, a full tax invoice is required. R5 000. */
export const FULL_TAX_INVOICE_ABOVE = 500_000n;
const ISSUE_WITHIN_DAYS = 21;

export type SalesInvoiceDraft = {
  title: string;
  supplierName: string;
  supplierAddress: string;
  supplierVatNumber: string;
  recipientName: string;
  recipientAddress: string;
  recipientVatNumber: string;
  recipientIsVendor: boolean;
  serialNumber: string;
  invoiceDate: string;
  supplyDate: string;
  lines: readonly { description: string; quantity: string }[];
  netMinor: bigint;
  vatMinor: bigint;
  totalMinor: bigint;
  zeroRated: boolean;
};

export type InvoiceFinding = {
  ruleId: string;
  severity: "block" | "warn";
  message: string;
};

export const INVOICE_RULES: readonly PackRule[] = [
  {
    id: "title",
    description: "A full tax invoice is titled Tax Invoice.",
  },
  {
    id: "supplier",
    description: "Supplier name, address, and VAT number are present.",
  },
  {
    id: "recipient",
    description: "Recipient name and address are present.",
  },
  {
    id: "recipient-vat",
    description: "A vendor recipient above R5 000 has a VAT number.",
  },
  {
    id: "serial-and-date",
    description: "Serial number and invoice date are present.",
  },
  {
    id: "lines",
    description: "Each line has a description and a quantity.",
  },
  {
    id: "totals",
    description: "Total consideration equals value plus VAT.",
  },
  {
    id: "issue-within-21-days",
    description: "The invoice is issued within 21 days of supply.",
  },
];

function present(value: string): boolean {
  return value.trim().length > 0;
}

function daysAfter(supply: string, invoice: string): number | null {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(supply) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(invoice)
  ) {
    return null;
  }
  const start = Date.parse(`${supply}T00:00:00Z`);
  const end = Date.parse(`${invoice}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return null;
  }
  return Math.round((end - start) / 86_400_000);
}

function needsFullInvoice(draft: SalesInvoiceDraft): boolean {
  if (draft.totalMinor <= NO_TAX_INVOICE_AT_OR_BELOW) {
    return false;
  }
  if (draft.zeroRated) {
    return true;
  }
  return draft.totalMinor > FULL_TAX_INVOICE_ABOVE;
}

/** Checks from the SA tax-invoice rules. Amounts are minor units. */
export function checkSalesInvoice(draft: SalesInvoiceDraft): InvoiceFinding[] {
  if (draft.totalMinor <= NO_TAX_INVOICE_AT_OR_BELOW) {
    return [];
  }

  const findings: InvoiceFinding[] = [];
  if (draft.totalMinor !== draft.netMinor + draft.vatMinor) {
    findings.push({
      ruleId: "totals",
      severity: "block",
      message: "Total consideration must equal value plus VAT.",
    });
  }

  if (needsFullInvoice(draft)) {
    if (draft.title !== "Tax Invoice") {
      findings.push({
        ruleId: "title",
        severity: "block",
        message: 'Title must be "Tax Invoice".',
      });
    }
    if (
      !present(draft.supplierName) ||
      !present(draft.supplierAddress) ||
      !present(draft.supplierVatNumber)
    ) {
      findings.push({
        ruleId: "supplier",
        severity: "block",
        message: "Supplier name, address, and VAT number are required.",
      });
    }
    if (!present(draft.recipientName) || !present(draft.recipientAddress)) {
      findings.push({
        ruleId: "recipient",
        severity: "block",
        message: "Recipient name and address are required.",
      });
    }
    if (
      draft.recipientIsVendor &&
      draft.totalMinor > FULL_TAX_INVOICE_ABOVE &&
      !present(draft.recipientVatNumber)
    ) {
      findings.push({
        ruleId: "recipient-vat",
        severity: "block",
        message: "A vendor recipient above R5 000 needs a VAT number.",
      });
    }
    if (!present(draft.serialNumber) || !present(draft.invoiceDate)) {
      findings.push({
        ruleId: "serial-and-date",
        severity: "block",
        message: "Serial number and invoice date are required.",
      });
    }
    if (
      draft.lines.length === 0 ||
      draft.lines.some(
        (line) => !present(line.description) || !present(line.quantity),
      )
    ) {
      findings.push({
        ruleId: "lines",
        severity: "block",
        message: "Each line needs a description and a quantity.",
      });
    }
  }

  const elapsed = daysAfter(draft.supplyDate, draft.invoiceDate);
  if (elapsed !== null && elapsed > ISSUE_WITHIN_DAYS) {
    findings.push({
      ruleId: "issue-within-21-days",
      severity: "warn",
      message: "Invoice date is more than 21 days after the supply date.",
    });
  }

  return findings;
}
