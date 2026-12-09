import { createHash } from "node:crypto";

/** Trim, collapse whitespace, and uppercase. Used only inside the fingerprint. */
export function normaliseDescription(description: string): string {
  return description.trim().replace(/\s+/g, " ").toUpperCase();
}

/**
 * sha256 of account, date, amount, normalised description, and running balance.
 * A missing balance is an empty segment, so it matches a ledger line that has none.
 */
export function fingerprint(input: {
  accountKey: string;
  date: string;
  amountMinor: bigint;
  description: string;
  balanceMinor?: bigint | null;
}): string {
  const balance =
    input.balanceMinor === undefined || input.balanceMinor === null
      ? ""
      : input.balanceMinor.toString();
  const payload = [
    input.accountKey,
    input.date,
    input.amountMinor.toString(),
    normaliseDescription(input.description),
    balance,
  ].join("|");
  return createHash("sha256").update(payload).digest("hex");
}
