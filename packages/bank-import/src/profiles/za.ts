import type { BankImportProfile, CsvLayout } from "../types.js";

const strip = ["R", "ZAR"] as const;

/**
 * Synthetic layouts for five South African banks.
 * They are data. The parser does not import this module.
 * These are not copies of customer exports. A file that does not match
 * can use the generic column map.
 */
export const southAfricanProfiles: readonly BankImportProfile[] = [
  {
    id: "fnb",
    label: "FNB",
    csv: layout({
      delimiter: ",",
      dateColumn: "Date",
      descriptionColumn: "Description",
      amountColumn: "Amount",
      balanceColumn: "Balance",
      dateOrder: "DMY",
      decimalMark: ".",
    }),
  },
  {
    id: "standard_bank",
    label: "Standard Bank",
    csv: layout({
      delimiter: ",",
      dateColumn: "Date",
      descriptionColumn: "Description",
      debitColumn: "Debit",
      creditColumn: "Credit",
      balanceColumn: "Balance",
      dateOrder: "DMY",
      decimalMark: ".",
    }),
  },
  {
    id: "absa",
    label: "Absa",
    csv: layout({
      delimiter: ",",
      dateColumn: "Transaction Date",
      descriptionColumn: "Narrative",
      amountColumn: "Amount",
      balanceColumn: "Running Balance",
      dateOrder: "YMD",
      decimalMark: ".",
    }),
  },
  {
    id: "nedbank",
    label: "Nedbank",
    csv: layout({
      delimiter: ";",
      dateColumn: "Date",
      descriptionColumn: "Description",
      debitColumn: "Debit Amount",
      creditColumn: "Credit Amount",
      balanceColumn: "Balance",
      dateOrder: "YMD",
      decimalMark: ".",
    }),
  },
  {
    id: "capitec",
    label: "Capitec",
    csv: layout({
      delimiter: ",",
      dateColumn: "Posting Date",
      descriptionColumn: "Details",
      creditColumn: "Money In",
      debitColumn: "Money Out",
      balanceColumn: "Balance",
      dateOrder: "DMY",
      decimalMark: ",",
    }),
  },
];

function layout(
  fields: Omit<CsvLayout, "hasHeader" | "skipLines" | "strip">,
): CsvLayout {
  return { hasHeader: true, skipLines: 0, strip, ...fields };
}
