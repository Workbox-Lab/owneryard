import Papa from "papaparse";

import { parseDate, parseMinor } from "./money.js";
import type { CsvLayout, RawLine } from "./types.js";

type ColumnIndex = {
  date: number;
  description: number;
  amount?: number;
  debit?: number;
  credit?: number;
  balance?: number;
};

/** Reads a CSV with the layout the caller passed. Column names are data. */
export function readCsv(content: string, layout: CsvLayout): RawLine[] {
  const skipped = content.split(/\r?\n/).slice(layout.skipLines).join("\n");
  const parsed = Papa.parse<string[]>(skipped, {
    header: false,
    skipEmptyLines: "greedy",
    delimiter: layout.delimiter,
  });
  const failure = parsed.errors[0];
  if (failure !== undefined) {
    throw new Error(failure.message);
  }
  const rows = parsed.data.filter((row): row is string[] => Array.isArray(row));
  if (rows.length === 0) return [];
  const header = layout.hasHeader ? rows[0] : undefined;
  const body = layout.hasHeader ? rows.slice(1) : rows;
  const columns =
    header === undefined ? positional(layout) : named(header, layout);
  const lines: RawLine[] = [];
  for (const row of body) {
    if (rowIsEmpty(row, columns)) continue;
    lines.push(readRow(row, columns, layout));
  }
  return lines;
}

/** Header cells for profile detection. Undefined when the file has no header row. */
export function headerCells(
  content: string,
  layout: CsvLayout,
): string[] | undefined {
  if (!layout.hasHeader) return undefined;
  const line = content
    .split(/\r?\n/)
    .slice(layout.skipLines)
    .find((row) => row.trim().length > 0);
  if (line === undefined) return undefined;
  const parsed = Papa.parse<string[]>(line, {
    header: false,
    delimiter: layout.delimiter,
  });
  const row = parsed.data[0];
  if (!Array.isArray(row)) return undefined;
  return row.map((cell) => cell.trim().toLowerCase());
}

/** Column names that must all appear before a profile is a match. */
export function requiredColumnNames(layout: CsvLayout): string[] {
  const names = [layout.dateColumn, layout.descriptionColumn];
  if (layout.amountColumn !== undefined) {
    names.push(layout.amountColumn);
  } else {
    if (layout.debitColumn !== undefined) names.push(layout.debitColumn);
    if (layout.creditColumn !== undefined) names.push(layout.creditColumn);
  }
  if (layout.balanceColumn !== undefined) names.push(layout.balanceColumn);
  return names;
}

function named(header: string[], layout: CsvLayout): ColumnIndex {
  const cells = header.map((cell) => cell.trim().toLowerCase());
  const find = (name: string): number => {
    const index = cells.indexOf(name.trim().toLowerCase());
    if (index < 0) throw new Error(`Column ${name} is missing`);
    return index;
  };
  return {
    date: find(layout.dateColumn),
    description: find(layout.descriptionColumn),
    ...(layout.amountColumn !== undefined
      ? { amount: find(layout.amountColumn) }
      : {}),
    ...(layout.debitColumn !== undefined
      ? { debit: find(layout.debitColumn) }
      : {}),
    ...(layout.creditColumn !== undefined
      ? { credit: find(layout.creditColumn) }
      : {}),
    ...(layout.balanceColumn !== undefined
      ? { balance: find(layout.balanceColumn) }
      : {}),
  };
}

function positional(layout: CsvLayout): ColumnIndex {
  return {
    date: columnIndex(layout.dateColumn),
    description: columnIndex(layout.descriptionColumn),
    ...(layout.amountColumn !== undefined
      ? { amount: columnIndex(layout.amountColumn) }
      : {}),
    ...(layout.debitColumn !== undefined
      ? { debit: columnIndex(layout.debitColumn) }
      : {}),
    ...(layout.creditColumn !== undefined
      ? { credit: columnIndex(layout.creditColumn) }
      : {}),
    ...(layout.balanceColumn !== undefined
      ? { balance: columnIndex(layout.balanceColumn) }
      : {}),
  };
}

function columnIndex(name: string): number {
  if (!/^\d+$/.test(name)) {
    throw new Error(`Column ${name} needs a header row`);
  }
  return Number(name);
}

function readRow(
  row: string[],
  columns: ColumnIndex,
  layout: CsvLayout,
): RawLine {
  const dateText = cell(row, columns.date);
  if (dateText.length === 0) {
    throw new Error("A statement line is missing its date");
  }
  const line: RawLine = {
    date: parseDate(dateText, layout.dateOrder),
    amountMinor: amountOf(row, columns, layout),
    description: cell(row, columns.description),
  };
  if (columns.balance !== undefined) {
    const balance = cell(row, columns.balance);
    if (balance.length > 0) {
      line.balanceMinor = parseMinor(
        balance,
        layout.decimalMark,
        layout.strip ?? [],
      );
    }
  }
  return line;
}

function amountOf(
  row: string[],
  columns: ColumnIndex,
  layout: CsvLayout,
): bigint {
  const strip = layout.strip ?? [];
  if (columns.amount !== undefined) {
    return parseMinor(cell(row, columns.amount), layout.decimalMark, strip);
  }
  if (columns.debit === undefined || columns.credit === undefined) {
    throw new Error(
      "A column map needs an amount column or debit and credit columns",
    );
  }
  const debit = magnitude(
    parseMinor(cell(row, columns.debit), layout.decimalMark, strip),
  );
  const credit = magnitude(
    parseMinor(cell(row, columns.credit), layout.decimalMark, strip),
  );
  if (debit !== 0n && credit !== 0n) {
    throw new Error("A line has both a debit and a credit");
  }
  return credit - debit;
}

function rowIsEmpty(row: string[], columns: ColumnIndex): boolean {
  const indexes = [
    columns.date,
    columns.description,
    columns.amount,
    columns.debit,
    columns.credit,
    columns.balance,
  ].filter((index): index is number => index !== undefined);
  return indexes.every((index) => cell(row, index).length === 0);
}

function cell(row: string[], index: number): string {
  return (row[index] ?? "").trim();
}

function magnitude(amount: bigint): bigint {
  return amount < 0n ? -amount : amount;
}
