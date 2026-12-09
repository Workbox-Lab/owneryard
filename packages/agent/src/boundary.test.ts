import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const BANNED = ["Owneryard", "Thesys", "Autofix", "country-za", "ZAR", "15%"];

describe("agent boundary", () => {
  it("does not hard-code the product name or a paid OpenUI host", () => {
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
