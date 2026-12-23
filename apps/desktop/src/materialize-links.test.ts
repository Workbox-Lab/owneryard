import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  hoistHiddenPackages,
  materializeLinks,
} from "../scripts/materialize-links.mjs";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
  roots.length = 0;
});

describe("packed backend links", () => {
  it("turns a linked package into a real directory the bundler can copy", () => {
    const root = mkdtempSync(join(tmpdir(), "tallyhand-links-"));
    roots.push(root);
    const store = join(root, "store", "config");
    mkdirSync(store, { recursive: true });
    writeFileSync(
      join(store, "package.json"),
      '{"name":"@tallyhand/config"}\n',
    );
    const linked = join(root, "node_modules", "@tallyhand");
    mkdirSync(linked, { recursive: true });
    symlinkSync(store, join(linked, "config"));

    materializeLinks(root);

    const packed = join(linked, "config");
    expect(lstatSync(packed).isSymbolicLink()).toBe(false);
    expect(lstatSync(packed).isDirectory()).toBe(true);
    expect(readFileSync(join(packed, "package.json"), "utf8")).toContain(
      "@tallyhand/config",
    );
  });

  it("hoists a hidden dependency so a copied package can still resolve it", () => {
    const root = mkdtempSync(join(tmpdir(), "tallyhand-hoist-"));
    roots.push(root);
    const hidden = join(
      root,
      "node_modules",
      ".pnpm",
      "node_modules",
      "@tallyhand",
      "bank-import",
    );
    mkdirSync(hidden, { recursive: true });
    writeFileSync(
      join(hidden, "package.json"),
      '{"name":"@tallyhand/bank-import"}\n',
    );

    hoistHiddenPackages(root);

    expect(
      readFileSync(
        join(root, "node_modules", "@tallyhand", "bank-import", "package.json"),
        "utf8",
      ),
    ).toContain("@tallyhand/bank-import");
  });
});
