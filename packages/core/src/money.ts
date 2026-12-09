declare const minorBrand: unique symbol;

/** Integer minor units of whatever currency a country pack names. */
export type MinorUnits = bigint & { readonly [minorBrand]: true };

/**
 * Mark an integer amount as minor units.
 * Floats are rejected. There is no currency here.
 */
export function asMinor(value: bigint): MinorUnits {
  if (typeof value !== "bigint") {
    throw new TypeError("Money must be an integer number of minor units");
  }
  return value as MinorUnits;
}

/** Round `numerator / denominator` half away from zero. */
export function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError("denominator must be a positive integer");
  }
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  const quotient = absolute / denominator;
  const remainder = absolute % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function assertRateBp(rateBp: number): void {
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new RangeError("rateBp must be an integer from 0 to 10000");
  }
}

/**
 * Tax on an amount that does not yet include tax.
 * `rateBp` is basis points of the net (10000 = 100%). The rate is an argument.
 */
export function vatFromExclusive(netMinor: bigint, rateBp: number): bigint {
  asMinor(netMinor);
  assertRateBp(rateBp);
  if (rateBp === 0 || netMinor === 0n) {
    return 0n;
  }
  return roundHalfUp(netMinor * BigInt(rateBp), 10_000n);
}

/**
 * Tax included in a gross amount.
 * Tax = roundHalfUp(gross × rateBp / (10000 + rateBp)).
 */
export function vatFromInclusive(grossMinor: bigint, rateBp: number): bigint {
  asMinor(grossMinor);
  assertRateBp(rateBp);
  if (rateBp === 0 || grossMinor === 0n) {
    return 0n;
  }
  const rate = BigInt(rateBp);
  return roundHalfUp(grossMinor * rate, 10_000n + rate);
}

/** One line priced exclusive of tax. Quantity is a whole number of units. */
export function lineFromExclusive(input: {
  quantity: bigint;
  unitMinor: bigint;
  rateBp: number;
}): { netMinor: bigint; vatMinor: bigint; totalMinor: bigint } {
  if (typeof input.quantity !== "bigint") {
    throw new TypeError("quantity must be an integer");
  }
  const netMinor = input.quantity * asMinor(input.unitMinor);
  const vatMinor = vatFromExclusive(netMinor, input.rateBp);
  return { netMinor, vatMinor, totalMinor: netMinor + vatMinor };
}
