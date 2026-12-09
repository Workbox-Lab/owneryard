import { describe, expect, it } from "vitest";

import {
  asMinor,
  lineFromExclusive,
  roundHalfUp,
  vatFromExclusive,
  vatFromInclusive,
} from "./money.js";

describe("minor units", () => {
  it("rejects values that are not integers", () => {
    expect(() => asMinor(1.5 as unknown as bigint)).toThrow(/integer/);
  });

  it("adds minor units with no currency attached", () => {
    expect(asMinor(100n) + asMinor(25n)).toBe(125n);
  });
});

describe("vat maths", () => {
  it("applies whatever rate it is given", () => {
    expect(vatFromExclusive(1_000_000n, 1600)).toBe(160_000n);
    expect(vatFromExclusive(1_000_000n, 0)).toBe(0n);
    expect(vatFromInclusive(11_600n, 1600)).toBe(1_600n);
  });

  it("rounds half away from zero", () => {
    expect(roundHalfUp(1n, 2n)).toBe(1n);
    expect(roundHalfUp(-1n, 2n)).toBe(-1n);
    expect(roundHalfUp(1n, 3n)).toBe(0n);
  });

  it("sums a line from quantity and a unit amount", () => {
    const line = lineFromExclusive({
      quantity: 4n,
      unitMinor: 250n,
      rateBp: 1000,
    });
    expect(line).toEqual({
      netMinor: 1_000n,
      vatMinor: 100n,
      totalMinor: 1_100n,
    });
  });
});
