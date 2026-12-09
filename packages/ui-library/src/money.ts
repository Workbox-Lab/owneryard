import { formatRand } from "@tallyhand/country-za/format";

/**
 * Format integer cents with the country pack's Rand display.
 * Unsafe numbers are not coerced into an amount.
 */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    return "—";
  }
  return formatRand(BigInt(cents), "dot");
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
