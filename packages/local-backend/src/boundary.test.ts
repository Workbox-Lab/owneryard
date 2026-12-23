import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = dirname(fileURLToPath(import.meta.url));
const banned = ["Owneryard", "formatRand", "Thesys", "Autofix", "WhatsApp"];

describe("local backend boundary", () => {
  it("does not hard-code the product name or a country formatter", () => {
    const hits: string[] = [];
    for (const file of sourceFiles(root)) {
      if (file.endsWith(".test.ts")) {
        continue;
      }
      const text = readFileSync(file, "utf8");
      for (const token of banned) {
        if (text.includes(token)) {
          hits.push(`${file} ${token}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("does not import the file ledger", () => {
    const hits: string[] = [];
    for (const file of sourceFiles(root)) {
      if (file.endsWith(".test.ts")) {
        continue;
      }
      const text = readFileSync(file, "utf8");
      if (text.includes("@tallyhand/ledger-beancount")) {
        hits.push(file);
      }
    }
    expect(hits).toEqual([]);
  });
});

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(directory)) {
    if (name === "node_modules" || name === "dist") {
      continue;
    }
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      found.push(...sourceFiles(path));
      continue;
    }
    if (name.endsWith(".ts")) {
      found.push(path);
    }
  }
  return found;
}
