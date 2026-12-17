import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const banned = [
  "Owneryard",
  "graph.facebook",
  "graph.whatsapp",
  "api.facebook",
  "fetch(",
];

describe("whatsapp boundary", () => {
  it("keeps the product name and live network calls out of the webhook", () => {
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
