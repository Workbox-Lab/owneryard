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
    ) as { remote?: unknown; permissions: string[] };
    expect(capability.remote).toBeUndefined();
    expect(capability.permissions).toContain("allow-secrets-get");
    expect(capability.permissions).toContain("allow-secrets-set");
    expect(capability.permissions).toContain("allow-secrets-delete");
    expect(capability.permissions).not.toContain("allow-secrets-list");
  });
});
