/** Integer cents in, a display string out. The active country pack supplies this. */
export type MoneyFormatter = (minor: bigint) => string;

/**
 * Format integer cents with the caller's formatter.
 * Unsafe numbers are not coerced into an amount.
 */
export function formatCents(cents: number, format: MoneyFormatter): string {
  if (!Number.isSafeInteger(cents)) {
    return "—";
  }
  return format(BigInt(cents));
}

/** Minor units with a decimal point and no currency symbol. */
export function decimalMinor(minor: bigint): string {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

export function readCents(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    return undefined;
  }
  return value;
}

export function isCentsKey(key: string): boolean {
  return key.endsWith("_cents");
}
