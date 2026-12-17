import { vatFromExclusive, type CountryPack } from "@tallyhand/core";

export type ScriptedSlip = {
  date: string;
  supplier: string;
  taxCode: string;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  fields: {
    name: string;
    value: string;
    confidence: number;
  }[];
};

/**
 * Extraction stand-in for the slip screen. Amounts follow the pack's input
 * tax rate. No model is called.
 */
export function scriptedSlip(pack: CountryPack): ScriptedSlip {
  const code = pack
    .taxCodes()
    .find((item) => item.direction === "input" && item.rateBp > 0);
  if (code === undefined) {
    throw new Error("The country pack has no input tax code");
  }
  const netMinor = 10_000n;
  const taxMinor = vatFromExclusive(netMinor, code.rateBp);
  const totalMinor = netMinor + taxMinor;
  return {
    date: "2026-03-10",
    supplier: "Fuel Stop",
    taxCode: code.code,
    netMinor,
    taxMinor,
    totalMinor,
    fields: [
      { name: "Supplier", value: "Fuel Stop", confidence: 0.96 },
      {
        name: "Total",
        value: pack.format.money(totalMinor),
        confidence: 0.72,
      },
      { name: "VAT", value: pack.format.money(taxMinor), confidence: 0.91 },
    ],
  };
}
