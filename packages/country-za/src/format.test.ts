import { describe, expect, it } from "vitest";

import { formatRand, parseRand } from "./format.js";

function normalise(value: string): string {
  return value.replaceAll("\u00A0", " ").replaceAll("\u202F", " ");
}

describe("formatRand", () => {
  it("normalises the CLDR style to grouped rand with a comma decimal", () => {
    expect(normalise(formatRand(977500n, "cldr"))).toBe("R 9 775,00");
  });

  it("formats the dot style used on SA business documents", () => {
    expect(formatRand(977500n, "dot")).toBe("R9,775.00");
  });
});

describe("parseRand", () => {
  it.each([
    ["R 1 234,56", 123456n],
    ["1234.56", 123456n],
    ["1,234.56", 123456n],
    ["-1 234,56", -123456n],
    ["1234.56-", -123456n],
    ["(1 234.56)", -123456n],
    ["1 234,56 CR", 123456n],
    ["1 234,56 DR", -123456n],
    ["R\u00A09\u00A0775,00", 977500n],
  ])("accepts %j", (input, expected) => {
    expect(parseRand(input)).toBe(expected);
  });
});
