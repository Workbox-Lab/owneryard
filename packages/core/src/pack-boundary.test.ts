import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const BANNED = [
  "ZAR",
  "Rand",
  "en-ZA",
  "Tax Invoice",
  "IN-ZR",
  "IN-SR",
  "SR-CAP",
  "15/115",
  "country-za",
  "VAT201",
  "EMP201",
  "SARS",
];

describe("country pack boundary", () => {
  it("keeps currency, rates, and tax codes out of core source", () => {
    const sourceDir = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(sourceDir).filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
    );
    expect(files.length).toBeGreaterThan(0);
    const combined = files
      .map((name) => readFileSync(join(sourceDir, name), "utf8"))
      .join("\n");
    for (const token of BANNED) {
      expect(combined, token).not.toContain(token);
    }
  });
});
