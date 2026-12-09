/** Year-month-day, day-month-year, or month-day-year. The profile chooses. */
export type DateOrder = "YMD" | "DMY" | "MDY";

/**
 * How one bank's CSV is laid out. Another country adds a profile object.
 * The parser does not name banks.
 */
export type CsvLayout = {
  delimiter: string;
  hasHeader: boolean;
  skipLines: number;
  dateColumn: string;
  descriptionColumn: string;
  amountColumn?: string;
  debitColumn?: string;
  creditColumn?: string;
  balanceColumn?: string;
  dateOrder: DateOrder;
  decimalMark: "." | ",";
  /** Tokens removed before the amount is read, such as a currency code. */
  strip?: readonly string[];
};

/** A bank export layout. Identification is the column names, not a code branch. */
export type BankImportProfile = {
  id: string;
  label: string;
  csv?: CsvLayout;
};

/** Caller-supplied mapping for a file that matches no saved profile. */
export type ColumnMap = {
  date: string;
  description: string;
  amount?: string;
  debit?: string;
  credit?: string;
  balance?: string;
  delimiter?: string;
  dateOrder?: DateOrder;
  decimalMark?: "." | ",";
  hasHeader?: boolean;
  strip?: readonly string[];
};

export type BalanceCheck = "ok" | "mismatch" | "unavailable";

export type StatementLine = {
  date: string;
  amountMinor: bigint;
  description: string;
  balanceMinor?: bigint;
  fingerprint: string;
  duplicate: boolean;
};

export type ParsedStatement = {
  profileId: string;
  lines: readonly StatementLine[];
  fresh: readonly StatementLine[];
  duplicates: readonly StatementLine[];
  balanceCheck: BalanceCheck;
  openingMinor: bigint | null;
  closingMinor: bigint | null;
  normalisedCsv: string;
};

export type ParseBankFileInput = {
  content: string;
  accountKey: string;
  profileId?: string;
  columnMap?: ColumnMap;
  profiles?: readonly BankImportProfile[];
  seenFingerprints?: readonly string[];
};

/** A row before fingerprinting. Shared by the CSV and OFX readers. */
export type RawLine = {
  date: string;
  amountMinor: bigint;
  description: string;
  balanceMinor?: bigint;
};
