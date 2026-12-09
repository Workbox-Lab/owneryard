import { describe, expect, it } from "vitest";

import {
  majorToMinor,
  minorToMajor,
  percentToRateBp,
  ratePercent,
} from "./money.js";

describe("money at the HTTP boundary", () => {
  it("converts minor units to a major decimal without float multiplication", () => {
    expect(minorToMajor(116_000n)).toBe(1160);
    expect(minorToMajor(160n)).toBe(1.6);
    expect(minorToMajor(-250n)).toBe(-2.5);
    expect(majorToMinor(1160)).toBe(116_000n);
    expect(majorToMinor(1.6)).toBe(160n);
  });

  it("converts basis points to the percent the ledger stores", () => {
    expect(ratePercent(1600)).toBe(16);
    expect(ratePercent(0)).toBe(0);
    expect(percentToRateBp(16)).toBe(1600);
    expect(percentToRateBp(15)).toBe(1500);
  });
});
