import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const BANNED = [
  /\bZAR\b/,
  /\bRand\b/,
  /en-ZA/,
  /Tax Invoice/,
  /\bIN-ZR\b/,
  /\bIN-SR\b/,
  /\bSR-CAP\b/,
  /\bSR\b/,
  /15\/115/,
  /15%/,
  /\bfnb\b/i,
  /\babsa\b/i,
  /\bnedbank\b/i,
  /\bcapitec\b/i,
  /standard_bank/,
  /vat201/i,
];

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      if (name === "bin") {
        continue;
      }
      found.push(...sourceFiles(path));
      continue;
    }
    if (name.endsWith(".test.ts")) {
      continue;
    }
    if (name.endsWith(".ts") || name.endsWith(".sql")) {
      found.push(path);
    }
  }
  return found;
}

describe("schema country boundary", () => {
  it("keeps currencies, rates, and tax codes out of the database package", () => {
    const root = fileURLToPath(new URL(".", import.meta.url));
    const files = [
      ...sourceFiles(root),
      ...sourceFiles(fileURLToPath(new URL("../migrations", import.meta.url))),
    ];
    expect(files.length).toBeGreaterThan(0);
    const combined = files.map((path) => readFileSync(path, "utf8")).join("\n");
    for (const pattern of BANNED) {
      expect(combined, pattern.toString()).not.toMatch(pattern);
    }
  });
});
