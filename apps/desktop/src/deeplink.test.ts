import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PRODUCT_NAME } from "@tallyhand/config/product";
import { describe, expect, it } from "vitest";

import { browserCallbackUrl } from "./deeplink";

const here = dirname(fileURLToPath(import.meta.url));

describe("browser sign-in callback", () => {
  it("uses the product name, lowercased, and the auth/callback path", () => {
    const scheme = PRODUCT_NAME.toLowerCase();
    expect(browserCallbackUrl()).toBe(`${scheme}://auth/callback`);
    const config = JSON.parse(
      readFileSync(join(here, "../src-tauri/tauri.conf.json"), "utf8"),
    ) as {
      plugins: { "deep-link": { desktop: { schemes: string[] } } };
    };
    expect(config.plugins["deep-link"].desktop.schemes).toEqual([scheme]);
  });

  it("does not let the shell list secrets or grant them to a remote page", () => {
    const bridge = readFileSync(join(here, "bridge.ts"), "utf8");
    expect(bridge).toContain('invoke<string>("secrets_get"');
    expect(bridge).not.toContain("secrets_list");
    const capability = JSON.parse(
      readFileSync(join(here, "../src-tauri/capabilities/shell.json"), "utf8"),
    ) as { remote?: unknown; local?: boolean; permissions: string[] };
    expect(capability.remote).toBeUndefined();
    expect(capability.local).toBe(true);
    expect(capability.permissions).toContain("allow-local-create-proposal");
    expect(capability.permissions).toContain("allow-local-approve-proposal");
    expect(capability.permissions).toContain("allow-secrets-get");
    expect(capability.permissions).toContain("allow-secrets-set");
    expect(capability.permissions).toContain("allow-secrets-delete");
    expect(capability.permissions).not.toContain("allow-secrets-list");
    expect(capability.permissions).not.toContain("allow-cache-snapshot");
  });

  it("packs the local backend into the desktop bundle", () => {
    const config = JSON.parse(
      readFileSync(join(here, "../src-tauri/tauri.conf.json"), "utf8"),
    ) as {
      build: { beforeBuildCommand: string };
      bundle: { resources: Record<string, string> };
    };
    expect(config.build.beforeBuildCommand).toContain("pack-backend");
    expect(config.bundle.resources["resources/local-backend/"]).toBe(
      "local-backend/",
    );
    const pack = readFileSync(
      join(here, "../scripts/pack-local-backend.mjs"),
      "utf8",
    );
    expect(pack).toContain("process.execPath");
    expect(pack).toContain("deploy");
    expect(pack).toContain("materializeLinks");
    expect(pack).toContain("hoistHiddenPackages");
    const rust = readFileSync(join(here, "../src-tauri/src/lib.rs"), "utf8");
    expect(rust).not.toContain("tauri.localhost");
    expect(rust).toContain("ShellHome");
    expect(rust).toContain("watch_quit_signals");
    const sidecar = readFileSync(
      join(here, "../src-tauri/src/sidecar.rs"),
      "utf8",
    );
    expect(sidecar).toContain("wait_until_stopped");
    expect(sidecar).toContain("PR_SET_PDEATHSIG");
    const books = readFileSync(join(here, "local-books.tsx"), "utf8");
    expect(books).toContain("locally approved");
    expect(books).toContain("does not store an invoice");
  });
});
