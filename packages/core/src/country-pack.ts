/** A tax rate in basis points. 10000 is 100%. */
export type VatRate = {
  id: string;
  rateBp: number;
};

export type RateTable = readonly VatRate[];

export type TaxDirection = "output" | "input";

/** A tax code. The code string and any return-field id belong to the pack. */
export type TaxCodeDef = {
  code: string;
  name: string;
  direction: TaxDirection;
  rateBp: number;
  returnField: string | null;
};

/**
 * An account a country pack wants in the ledger. `detailType` is the ledger's
 * own account-type key. The name and the key come from the pack.
 */
export type LedgerAccountDef = {
  key: string;
  name: string;
  code: string;
  type: "asset" | "liability" | "equity" | "income" | "expense";
  detailType: string;
};

export type PackRule = {
  id: string;
  description: string;
};

export type ReturnKind = "VAT" | "PAYROLL";

export type ReturnDrafter = {
  readonly kind: ReturnKind;
};

export type Deadline = {
  kind: string;
  due: string;
};

export type BankProfile = {
  id: string;
};

/**
 * What a country package supplies. Adding a country is a new package that
 * implements this. Core does not name currencies or rates.
 */
export type CountryPack = {
  readonly code: string;
  readonly currency: string;
  vatRates(): RateTable;
  taxCodes(): readonly TaxCodeDef[];
  ledgerAccounts(): readonly LedgerAccountDef[];
  invoiceRules(): readonly PackRule[];
  returnDraft(kind: ReturnKind): ReturnDrafter;
  deadlines(business: Readonly<Record<string, unknown>>): readonly Deadline[];
  readonly format: {
    money(minor: bigint): string;
    parseMoney(input: string): bigint;
  };
  bankProfiles(): readonly BankProfile[];
};
