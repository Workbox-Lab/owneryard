import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = dirname(fileURLToPath(import.meta.url));
const banned = ["Owneryard", "formatRand", "Thesys", "Autofix", "WhatsApp"];

describe("server-app boundary", () => {
  it("does not hard-code the product name, Rand, or a later channel", () => {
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
});

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(directory)) {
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
