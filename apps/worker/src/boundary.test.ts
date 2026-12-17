import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const banned = [
  "Owneryard",
  "WhatsApp",
  "Meta",
  "graph.facebook",
  "SARS",
  "ZAR",
  "formatRand",
  "country-za",
  "VAT201",
  "EMP201",
  "15%",
];

describe("worker boundary", () => {
  it("keeps the product name, a country, and a messenger out of the jobs", () => {
    const sourceDir = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(sourceDir).filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
    );
    const combined = files
      .map((name) => readFileSync(join(sourceDir, name), "utf8"))
      .join("\n");
    for (const token of banned) {
      expect(combined, token).not.toContain(token);
    }
  });
});
