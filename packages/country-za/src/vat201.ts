import { canonicalJson, sha256 } from "@tallyhand/core";

import {
  FULL_TAX_INVOICE_ABOVE,
  NO_TAX_INVOICE_AT_OR_BELOW,
} from "./invoice-rules.js";
import { assertIsoDate } from "./holidays.js";
import { TAX_CODE_LIST, type TaxCode } from "./tax-codes.js";
import { inclusiveVat } from "./vat.js";

export type TaxInvoiceEvidence = "full" | "abridged" | "till" | "none";

/** One supply or input already on an invoice. The date is the invoice date. */
export type Vat201Line = {
  taxCode: string;
  invoiceDate: string;
  grossMinor: bigint;
  vatMinor?: bigint;
  evidence?: TaxInvoiceEvidence;
  supplierVatNumber?: string;
};

export type Vat201Manual = {
  "9"?: bigint;
  "10"?: bigint;
  "11"?: bigint;
  "12"?: bigint;
  "14A"?: bigint;
  "15A"?: bigint;
  "16"?: bigint;
  "17"?: bigint;
  "18"?: bigint;
};

export type Vat201Field = {
  id: string;
  amountMinor: bigint;
  source: "computed" | "manual";
};

export type Vat201BlockerCode =
  | "FULL_TAX_INVOICE_REQUIRED"
  | "SUPPLIER_VAT_REQUIRED"
  | "ABRIDGED_TAX_INVOICE_REQUIRED"
  | "TILL_SLIP_REQUIRED"
  | "BAD_DATE";

export type Vat201Blocker = {
  code: Vat201BlockerCode;
  taxCode: string;
  invoiceDate: string;
  grossMinor: bigint;
  message: string;
};

export type Vat201Draft = {
  kind: "VAT201";
  status: "draft";
  basis: "invoice";
  periodStart: string;
  periodEnd: string;
  fields: readonly Vat201Field[];
  blockers: readonly Vat201Blocker[];
  warnings: readonly string[];
  outsidePeriod: number;
  hash: string;
};

type ManualId = "9" | "10" | "11" | "12" | "14A" | "15A" | "16" | "17" | "18";

const OUTPUT_CODES = ["SR", "SR-CAP", "ZR", "ZR-EXP", "EX", "NS"] as const;
type OutputCode = (typeof OUTPUT_CODES)[number];

function isTaxCode(code: string): code is TaxCode {
  return (TAX_CODE_LIST as readonly string[]).includes(code);
}

function isOutputCode(code: TaxCode): code is OutputCode {
  return (OUTPUT_CODES as readonly string[]).includes(code);
}

function readMinor(value: bigint, label: string): bigint {
  if (typeof value !== "bigint") {
    throw new TypeError(`${label} must be minor units`);
  }
  if (value < 0n) {
    throw new RangeError(`${label} must be zero or positive`);
  }
  return value;
}

function readManual(manual: Vat201Manual | undefined, id: ManualId): bigint {
  if (manual === undefined) {
    return 0n;
  }
  const value = manual[id];
  if (value === undefined) {
    return 0n;
  }
  if (typeof value !== "bigint") {
    throw new TypeError(`Manual field ${id} must be minor units`);
  }
  return value;
}

function evidenceOf(line: Vat201Line): TaxInvoiceEvidence {
  const evidence = line.evidence ?? "none";
  switch (evidence) {
    case "full":
    case "abridged":
    case "till":
    case "none":
      return evidence;
    default: {
      const unexpected: never = evidence;
      throw new TypeError(`Unknown evidence ${String(unexpected)}`);
    }
  }
}

function inputBlocker(line: Vat201Line): Vat201Blocker | undefined {
  const evidence = evidenceOf(line);
  const gross = line.grossMinor;
  const supplierVat = (line.supplierVatNumber ?? "").trim();
  if (gross > FULL_TAX_INVOICE_ABOVE) {
    if (evidence !== "full") {
      return {
        code: "FULL_TAX_INVOICE_REQUIRED",
        taxCode: line.taxCode,
        invoiceDate: line.invoiceDate,
        grossMinor: gross,
        message:
          "Input tax above R5 000 needs a full tax invoice with a supplier VAT number.",
      };
    }
    if (supplierVat.length === 0) {
      return {
        code: "SUPPLIER_VAT_REQUIRED",
        taxCode: line.taxCode,
        invoiceDate: line.invoiceDate,
        grossMinor: gross,
        message: "Input tax above R5 000 needs the supplier VAT number.",
      };
    }
    return undefined;
  }
  if (gross > NO_TAX_INVOICE_AT_OR_BELOW) {
    if (evidence === "full" || evidence === "abridged") {
      return undefined;
    }
    return {
      code: "ABRIDGED_TAX_INVOICE_REQUIRED",
      taxCode: line.taxCode,
      invoiceDate: line.invoiceDate,
      grossMinor: gross,
      message: "Input tax above R50 needs an abridged or full tax invoice.",
    };
  }
  if (evidence === "none") {
    return {
      code: "TILL_SLIP_REQUIRED",
      taxCode: line.taxCode,
      invoiceDate: line.invoiceDate,
      grossMinor: gross,
      message: "Input tax at or below R50 needs a till slip.",
    };
  }
  return undefined;
}

function claimVat(line: Vat201Line, code: TaxCode): bigint {
  if (line.vatMinor !== undefined) {
    return readMinor(line.vatMinor, "vatMinor");
  }
  return inclusiveVat(line.grossMinor, code);
}

/**
 * VAT201 draft on the invoice basis. Output fields sum invoice gross in the
 * period, and fields 4 and 4A are that gross times the standard fraction.
 * Input fields 14 and 15 sum VAT only where the tax invoice evidence is valid.
 * Accommodation (fields 5–9) is not calculated; a typed field 9 is kept and
 * warned. Nothing in this draft is sent to SARS.
 */
export function draftVat201(input: {
  periodStart: string;
  periodEnd: string;
  lines: readonly Vat201Line[];
  manual?: Vat201Manual;
}): Vat201Draft {
  assertIsoDate(input.periodStart);
  assertIsoDate(input.periodEnd);
  if (input.periodStart > input.periodEnd) {
    throw new RangeError("periodStart must be on or before periodEnd");
  }

  const gross: Record<OutputCode, bigint> = {
    SR: 0n,
    "SR-CAP": 0n,
    ZR: 0n,
    "ZR-EXP": 0n,
    EX: 0n,
    NS: 0n,
  };
  let field14 = 0n;
  let field15 = 0n;
  const blockers: Vat201Blocker[] = [];
  const warnings: string[] = [];
  let outsidePeriod = 0;

  for (const line of input.lines) {
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(line.invoiceDate);
    if (!dated) {
      blockers.push({
        code: "BAD_DATE",
        taxCode: line.taxCode,
        invoiceDate: line.invoiceDate,
        grossMinor: line.grossMinor,
        message: "Invoice date must be YYYY-MM-DD.",
      });
      continue;
    }
    try {
      assertIsoDate(line.invoiceDate);
    } catch {
      blockers.push({
        code: "BAD_DATE",
        taxCode: line.taxCode,
        invoiceDate: line.invoiceDate,
        grossMinor: line.grossMinor,
        message: "Invoice date must be YYYY-MM-DD.",
      });
      continue;
    }
    if (
      line.invoiceDate < input.periodStart ||
      line.invoiceDate > input.periodEnd
    ) {
      outsidePeriod += 1;
      continue;
    }
    readMinor(line.grossMinor, "grossMinor");
    if (!isTaxCode(line.taxCode)) {
      warnings.push(
        `Tax code ${line.taxCode} is not in this pack and was left off the draft.`,
      );
      continue;
    }
    const code = line.taxCode;
    if (isOutputCode(code)) {
      gross[code] += line.grossMinor;
      continue;
    }
    switch (code) {
      case "IN-CAP":
      case "IN-SR": {
        const blocker = inputBlocker(line);
        if (blocker !== undefined) {
          blockers.push(blocker);
          break;
        }
        const claim = claimVat(line, code);
        switch (code) {
          case "IN-CAP":
            field14 += claim;
            break;
          case "IN-SR":
            field15 += claim;
            break;
          default: {
            const unexpected: never = code;
            throw new Error(`Unknown tax code: ${String(unexpected)}`);
          }
        }
        break;
      }
      case "IN-ZR":
      case "IN-EX":
      case "IN-NC":
        if (line.vatMinor !== undefined && line.vatMinor !== 0n) {
          warnings.push(
            `Input code ${code} does not claim VAT. The amount was left off fields 14 and 15.`,
          );
        }
        break;
      default: {
        const unexpected: never = code;
        throw new Error(`Unknown tax code: ${String(unexpected)}`);
      }
    }
  }

  const manual9 = readManual(input.manual, "9");
  const manual10 = readManual(input.manual, "10");
  const manual11 = readManual(input.manual, "11");
  const manual12 = readManual(input.manual, "12");
  const manual14A = readManual(input.manual, "14A");
  const manual15A = readManual(input.manual, "15A");
  const manual16 = readManual(input.manual, "16");
  const manual17 = readManual(input.manual, "17");
  const manual18 = readManual(input.manual, "18");
  if (manual9 !== 0n) {
    warnings.push(
      "Fields 5–9 (accommodation) are not calculated in v0. Field 9 was entered by hand and is included in field 13.",
    );
  }

  const field1 = gross.SR;
  const field1A = gross["SR-CAP"];
  const field4 = inclusiveVat(field1, "SR");
  const field4A = inclusiveVat(field1A, "SR-CAP");
  const field13 = field4 + field4A + manual9 + manual11 + manual12;
  const field19 =
    field14 + manual14A + field15 + manual15A + manual16 + manual17 + manual18;
  const field20 = field13 - field19;

  const fields: Vat201Field[] = [
    { id: "1", amountMinor: field1, source: "computed" },
    { id: "1A", amountMinor: field1A, source: "computed" },
    { id: "2", amountMinor: gross.ZR, source: "computed" },
    { id: "2A", amountMinor: gross["ZR-EXP"], source: "computed" },
    { id: "3", amountMinor: gross.EX + gross.NS, source: "computed" },
    { id: "4", amountMinor: field4, source: "computed" },
    { id: "4A", amountMinor: field4A, source: "computed" },
    { id: "9", amountMinor: manual9, source: "manual" },
    { id: "10", amountMinor: manual10, source: "manual" },
    { id: "11", amountMinor: manual11, source: "manual" },
    { id: "12", amountMinor: manual12, source: "manual" },
    { id: "13", amountMinor: field13, source: "computed" },
    { id: "14", amountMinor: field14, source: "computed" },
    { id: "14A", amountMinor: manual14A, source: "manual" },
    { id: "15", amountMinor: field15, source: "computed" },
    { id: "15A", amountMinor: manual15A, source: "manual" },
    { id: "16", amountMinor: manual16, source: "manual" },
    { id: "17", amountMinor: manual17, source: "manual" },
    { id: "18", amountMinor: manual18, source: "manual" },
    { id: "19", amountMinor: field19, source: "computed" },
    { id: "20", amountMinor: field20, source: "computed" },
  ];

  const hash = sha256(
    canonicalJson({
      basis: "invoice",
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      fields: fields.map((field) => ({
        id: field.id,
        amountMinor: field.amountMinor.toString(),
      })),
      blockers: blockers.map((blocker) => ({
        code: blocker.code,
        taxCode: blocker.taxCode,
        invoiceDate: blocker.invoiceDate,
        grossMinor: blocker.grossMinor.toString(),
      })),
      warnings,
      outsidePeriod,
    }),
  );

  return {
    kind: "VAT201",
    status: "draft",
    basis: "invoice",
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    fields,
    blockers,
    warnings,
    outsidePeriod,
    hash,
  };
}

export const vatReturn = {
  kind: "VAT" as const,
  draft: draftVat201,
};
