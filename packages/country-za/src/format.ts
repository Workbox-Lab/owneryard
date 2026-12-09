export type MoneyFormat = "cldr" | "dot";

const CLDR = new Intl.NumberFormat("en-ZA", {
  style: "currency",
  currency: "ZAR",
});

/**
 * Format minor units as rand.
 * `"cldr"` is the Intl en-ZA currency format (tests normalise U+00A0).
 * `"dot"` is `R9,775.00`.
 */
export function formatRand(minor: bigint, style: MoneyFormat = "cldr"): string {
  if (typeof minor !== "bigint") {
    throw new TypeError("Amount must be integer minor units");
  }
  switch (style) {
    case "cldr":
      return formatCldr(minor);
    case "dot":
      return formatDot(minor);
    default: {
      const unexpected: never = style;
      throw new Error(`Unknown money format: ${String(unexpected)}`);
    }
  }
}

function formatCldr(minor: bigint): string {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = absolute % 100n;
  if (whole > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Amount is too large to format");
  }
  const amount = Number(whole) + Number(fraction) / 100;
  return CLDR.format(negative ? -amount : amount);
}

function formatDot(minor: bigint): string {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = (absolute / 100n).toString();
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}R${grouped}.${fraction}`;
}

const SPACE = /[\u00A0\u202F\u2007\u2009]/g;

/**
 * Parse a rand amount to integer minor units.
 * Accepts CLDR grouping, dot grouping, a leading R, parentheses, a trailing
 * minus, and CR (positive) or DR (negative) suffixes.
 */
export function parseRand(input: string): bigint {
  let text = input.trim().replace(SPACE, " ");
  if (text.length === 0) {
    throw new Error("Amount is empty");
  }

  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  const suffix = /\s*(CR|DR)\s*$/i.exec(text);
  if (suffix?.[1] !== undefined) {
    const mark = suffix[1].toUpperCase();
    text = text.slice(0, suffix.index).trim();
    negative = mark === "DR";
  }

  if (text.endsWith("-")) {
    negative = true;
    text = text.slice(0, -1).trim();
  }
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1).trim();
  } else if (text.startsWith("+")) {
    text = text.slice(1).trim();
  }

  text = text.replace(/^ZAR/i, "").replace(/^R/i, "").trim().replace(/ /g, "");
  if (!/^[\d.,]+$/.test(text)) {
    throw new Error("Amount is not a number");
  }

  const cents = minorFromSeparated(text);
  return negative ? -cents : cents;
}

function minorFromSeparated(text: string): bigint {
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let decimalAt = -1;
  if (lastComma >= 0 && lastDot >= 0) {
    decimalAt = Math.max(lastComma, lastDot);
  } else if (lastComma >= 0 && !/^\d{1,3}(,\d{3})+$/.test(text)) {
    decimalAt = lastComma;
  } else if (lastDot >= 0 && !/^\d{1,3}(\.\d{3})+$/.test(text)) {
    decimalAt = lastDot;
  }

  const wholeText =
    decimalAt >= 0
      ? text.slice(0, decimalAt).replace(/[.,]/g, "")
      : text.replace(/[.,]/g, "");
  const fractionText = decimalAt >= 0 ? text.slice(decimalAt + 1) : "";
  const whole = wholeText.length === 0 ? 0n : BigInt(wholeText);
  const digits = fractionText.replace(/\D/g, "");
  const firstTwo = digits.slice(0, 2).padEnd(2, "0");
  let cents = whole * 100n + BigInt(firstTwo);
  const next = digits[2];
  if (next !== undefined && next >= "5") {
    cents += 1n;
  }
  return cents;
}
