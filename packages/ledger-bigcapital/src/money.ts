/** The HTTP API uses major-unit decimals. This system stores 1/100 minor units. */

export function minorToMajor(minor: bigint): number {
  if (typeof minor !== "bigint") {
    throw new TypeError("Money must be an integer number of minor units");
  }
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const text = `${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
  const major = Number(text);
  return negative ? -major : major;
}

export function majorToMinor(major: number): bigint {
  if (!Number.isFinite(major)) {
    throw new TypeError("Amount must be a finite number");
  }
  const text = major.toFixed(2);
  const negative = text.startsWith("-");
  const [whole, fraction] = text.replace("-", "").split(".");
  const minor = BigInt(whole ?? "0") * 100n + BigInt(fraction ?? "0");
  return negative ? -minor : minor;
}

/** Basis points to the percent figure the ledger stores on a tax rate. */
export function ratePercent(rateBp: number): number {
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new RangeError("rateBp must be an integer from 0 to 10000");
  }
  return rateBp / 100;
}

export function percentToRateBp(percent: number): number {
  return Math.round(percent * 100);
}
