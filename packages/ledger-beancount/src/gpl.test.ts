import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("file-only boundary", () => {
  it("does not depend on Beancount or start another program", () => {
    const pkg = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(names.some((name) => name.toLowerCase().includes("beancount"))).toBe(
      false,
    );
    expect(names.some((name) => name.toLowerCase().includes("python"))).toBe(
      false,
    );
    const source = readdirSync(join(root, "src"))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => readFileSync(join(root, "src", name), "utf8"))
      .join("\n");
    expect(source).not.toContain("bean-query");
    expect(source).not.toContain("child_process");
    expect(source).not.toContain("beancount.plugins");
    expect(source).not.toContain("Copyright (C)");
  });
});
