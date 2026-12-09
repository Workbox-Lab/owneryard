import { Ofx } from "ofx-data-extractor";

import { parseDate, parseMinor } from "./money.js";
import type { RawLine } from "./types.js";

export type OfxStatement = {
  lines: RawLine[];
  closingMinor: bigint | null;
};

/**
 * Reads bank and credit-card transactions.
 * Amounts are taken from the library's original TRNAMT string, never from a float.
 * If the library rejects the file, a small SGML reader is the fallback.
 */
export function readOfx(content: string): OfxStatement {
  try {
    const parsed = readWithLibrary(content);
    if (parsed.lines.length > 0) return parsed;
  } catch {
    // The library could not read this file. The SGML reader below is the fallback.
  }
  const fallback = readSgml(content);
  if (fallback.lines.length === 0) {
    throw new Error("The OFX file has no transactions");
  }
  return fallback;
}

function readWithLibrary(content: string): OfxStatement {
  const ofx = new Ofx(content);
  const transactions = [
    ...asList(ofx.getBankTransferList()),
    ...asList(ofx.getCreditCardTransferList()),
  ];
  const lines: RawLine[] = [];
  for (const transaction of transactions) {
    const line = lineFromRecord(transaction);
    if (line === undefined) {
      throw new Error("OFX transaction amount was not a string");
    }
    lines.push(line);
  }
  return { lines, closingMinor: ledgerBalance(ofx.toJson()) };
}

function readSgml(content: string): OfxStatement {
  const lines: RawLine[] = [];
  for (const tag of ["STMTTRN", "CCSTMTTRN"]) {
    const chunks = content.split(new RegExp(`<${tag}>`, "i")).slice(1);
    for (const chunk of chunks) {
      const body =
        chunk.split(new RegExp(`</${tag}>|</BANKTRANLIST>|<${tag}>`, "i"))[0] ??
        chunk;
      const line = lineFromTags(body);
      if (line !== undefined) lines.push(line);
    }
  }
  const balance = /<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]*)/i.exec(content);
  const closingText = balance?.[1]?.trim();
  return {
    lines,
    closingMinor:
      closingText === undefined || closingText.length === 0
        ? null
        : parseMinor(closingText, "."),
  };
}

function lineFromRecord(value: unknown): RawLine | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (
    typeof record.TRNAMT !== "string" ||
    typeof record.DTPOSTED !== "string"
  ) {
    return undefined;
  }
  return {
    date: parseDate(record.DTPOSTED, "YMD"),
    amountMinor: parseMinor(record.TRNAMT, "."),
    description: joinDescription(record.NAME, record.MEMO),
  };
}

function lineFromTags(body: string): RawLine | undefined {
  const amount = tag(body, "TRNAMT");
  const posted = tag(body, "DTPOSTED");
  if (amount === undefined || posted === undefined) return undefined;
  return {
    date: parseDate(posted, "YMD"),
    amountMinor: parseMinor(amount, "."),
    description: joinDescription(tag(body, "NAME"), tag(body, "MEMO")),
  };
}

function joinDescription(name: unknown, memo: unknown): string {
  const left = typeof name === "string" ? name.trim() : "";
  const right = typeof memo === "string" ? memo.trim() : "";
  if (left.length > 0 && right.length > 0 && left !== right)
    return `${left} ${right}`;
  return left.length > 0 ? left : right;
}

function tag(body: string, name: string): string | undefined {
  const match = new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(body);
  const value = match?.[1]?.trim();
  return value === undefined || value.length === 0 ? undefined : value;
}

function ledgerBalance(value: unknown): bigint | null {
  const amount = findBalance(value);
  return amount === undefined ? null : parseMinor(amount, ".");
}

function findBalance(value: unknown): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findBalance(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const ledger = record.LEDGERBAL;
  if (ledger !== null && typeof ledger === "object" && !Array.isArray(ledger)) {
    const amount = (ledger as Record<string, unknown>).BALAMT;
    if (typeof amount === "string" && amount.trim().length > 0)
      return amount.trim();
  }
  for (const nested of Object.values(record)) {
    const found = findBalance(nested);
    if (found !== undefined) return found;
  }
  return undefined;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
