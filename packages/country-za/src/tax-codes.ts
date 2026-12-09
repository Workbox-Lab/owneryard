import type { TaxCodeDef } from "@tallyhand/core";

export const TAX_CODE_LIST = [
  "SR",
  "SR-CAP",
  "ZR",
  "ZR-EXP",
  "EX",
  "NS",
  "IN-SR",
  "IN-CAP",
  "IN-ZR",
  "IN-EX",
  "IN-NC",
] as const;

export type TaxCode = (typeof TAX_CODE_LIST)[number];

const STANDARD = 1500;

export const TAX_CODES: readonly (TaxCodeDef & { code: TaxCode })[] = [
  {
    code: "SR",
    name: "Standard rate 15%",
    direction: "output",
    rateBp: STANDARD,
    returnField: "1",
  },
  {
    code: "SR-CAP",
    name: "Standard rate 15% (capital)",
    direction: "output",
    rateBp: STANDARD,
    returnField: "1A",
  },
  {
    code: "ZR",
    name: "Zero-rated",
    direction: "output",
    rateBp: 0,
    returnField: "2",
  },
  {
    code: "ZR-EXP",
    name: "Zero-rated export",
    direction: "output",
    rateBp: 0,
    returnField: "2A",
  },
  {
    code: "EX",
    name: "Exempt",
    direction: "output",
    rateBp: 0,
    returnField: "3",
  },
  {
    code: "NS",
    name: "Non-supply",
    direction: "output",
    rateBp: 0,
    returnField: "3",
  },
  {
    code: "IN-SR",
    name: "Input standard rate",
    direction: "input",
    rateBp: STANDARD,
    returnField: "15",
  },
  {
    code: "IN-CAP",
    name: "Input capital",
    direction: "input",
    rateBp: STANDARD,
    returnField: "14",
  },
  {
    code: "IN-ZR",
    name: "Input zero-rated",
    direction: "input",
    rateBp: 0,
    returnField: null,
  },
  {
    code: "IN-EX",
    name: "Input exempt",
    direction: "input",
    rateBp: 0,
    returnField: null,
  },
  {
    code: "IN-NC",
    name: "Input not claimable",
    direction: "input",
    rateBp: 0,
    returnField: null,
  },
];

/** Basis points for a South African tax code. */
export function rateBpFor(code: TaxCode): number {
  switch (code) {
    case "SR":
    case "SR-CAP":
    case "IN-SR":
    case "IN-CAP":
      return STANDARD;
    case "ZR":
    case "ZR-EXP":
    case "EX":
    case "NS":
    case "IN-ZR":
    case "IN-EX":
    case "IN-NC":
      return 0;
    default: {
      const unexpected: never = code;
      throw new Error(`Unknown tax code: ${String(unexpected)}`);
    }
  }
}
