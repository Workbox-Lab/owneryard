import {
  parseBankFile,
  type ColumnMap,
  type ParsedStatement,
} from "@tallyhand/bank-import";

import type { JobDeps } from "./deps.js";

export type BankImportInput = {
  content: string;
  accountKey: string;
  profileId?: string;
  columnMap?: ColumnMap;
  seenFingerprints?: readonly string[];
};

export type BankImportResult = {
  profileId: string;
  parsed: number;
  fresh: number;
  duplicates: number;
  balanceCheck: ParsedStatement["balanceCheck"];
};

/**
 * Parses a statement. Profiles come from the caller. This does not post
 * lines to the ledger.
 */
export function parseImport(
  input: BankImportInput,
  deps: JobDeps,
): BankImportResult {
  const parsed = parseBankFile({
    content: input.content,
    accountKey: input.accountKey,
    profiles: deps.profiles,
    ...(input.profileId !== undefined ? { profileId: input.profileId } : {}),
    ...(input.columnMap !== undefined ? { columnMap: input.columnMap } : {}),
    ...(input.seenFingerprints !== undefined
      ? { seenFingerprints: input.seenFingerprints }
      : {}),
  });
  return {
    profileId: parsed.profileId,
    parsed: parsed.lines.length,
    fresh: parsed.fresh.length,
    duplicates: parsed.duplicates.length,
    balanceCheck: parsed.balanceCheck,
  };
}
