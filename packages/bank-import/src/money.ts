import type { DateOrder } from "./types.js";

/**
 * Reads an amount as integer minor units.
 * The decimal mark and any currency tokens come from the profile.
 * More than two fraction digits round half away from zero.
 */
export function parseMinor(
  raw: string,
  decimalMark: "." | ",",
  strip: readonly string[] = [],
): bigint {
  let text = raw.trim();
  if (text.length === 0) return 0n;
  for (const token of strip) {
    if (token.length === 0) continue;
    text = text.split(token).join("");
  }
  text = text.replaceAll(" ", "").replaceAll("\u00a0", "");
  let negative = false;
  if (text.startsWith("(") && text.endsWith(")") && text.length > 2) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  if (text.startsWith("+")) text = text.slice(1);
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1);
  }
  const thousands = decimalMark === "." ? "," : ".";
  const unsigned = text.split(thousands).join("");
  const pieces = unsigned.split(decimalMark);
  if (pieces.length > 2) {
    throw new Error(`Amount is not a number: ${raw}`);
  }
  const wholeText = pieces[0];
  const whole =
    wholeText === undefined || wholeText.length === 0 ? "0" : wholeText;
  const fraction = pieces[1] ?? "";
  if (
    !/^\d+$/.test(whole) ||
    (fraction.length > 0 && !/^\d+$/.test(fraction))
  ) {
    throw new Error(`Amount is not a number: ${raw}`);
  }
  const rounded = roundToCents(whole, fraction);
  const minor = BigInt(rounded.whole) * 100n + BigInt(rounded.fraction);
  return negative ? -minor : minor;
}

/** Reads a calendar date. Eight leading digits are taken as year, month, day. */
export function parseDate(raw: string, order: DateOrder): string {
  const text = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})(?:\d+)?$/.exec(text);
  if (compact !== null) {
    return calendar(part(compact, 1), part(compact, 2), part(compact, 3), raw);
  }
  const pieces = text
    .split(/[-/.]/)
    .map((piece) => piece.trim().split(/\s+/)[0] ?? "");
  if (pieces.length < 3) {
    throw new Error(`Date is not recognised: ${raw}`);
  }
  const first = pieces[0] ?? "";
  const second = pieces[1] ?? "";
  const third = pieces[2] ?? "";
  switch (order) {
    case "YMD":
      return calendar(expandYear(first), second, third, raw);
    case "DMY":
      return calendar(expandYear(third), second, first, raw);
    case "MDY":
      return calendar(expandYear(third), first, second, raw);
    default: {
      const unexpected: never = order;
      throw new Error(`Date order is not recognised: ${String(unexpected)}`);
    }
  }
}

function roundToCents(
  whole: string,
  fraction: string,
): { whole: string; fraction: string } {
  if (fraction.length <= 2) {
    return { whole, fraction: fraction.padEnd(2, "0") };
  }
  const keep = fraction.slice(0, 2);
  const roundUp = (fraction[2] ?? "0") >= "5";
  if (!roundUp) return { whole, fraction: keep };
  const bumped = BigInt(whole) * 100n + BigInt(keep) + 1n;
  const text = bumped.toString();
  if (text.length <= 2) {
    return { whole: "0", fraction: text.padStart(2, "0") };
  }
  return { whole: text.slice(0, -2), fraction: text.slice(-2) };
}

function part(match: RegExpExecArray, index: number): string {
  const value = match[index];
  if (value === undefined) {
    throw new Error("Date is not recognised");
  }
  return value;
}

function expandYear(year: string): string {
  if (year.length !== 2) return year;
  return Number(year) >= 70 ? `19${year}` : `20${year}`;
}

function calendar(
  year: string,
  month: string,
  day: string,
  raw: string,
): string {
  if (
    !/^\d{4}$/.test(year) ||
    !/^\d{1,2}$/.test(month) ||
    !/^\d{1,2}$/.test(day)
  ) {
    throw new Error(`Date is not a calendar date: ${raw}`);
  }
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    throw new Error(`Date is not a calendar date: ${raw}`);
  }
  return `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
