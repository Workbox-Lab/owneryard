import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { formatZaMoney } from "@tallyhand/country-za/display";
import { chromium, type Browser } from "playwright-core";
import { createServer as createViteServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const snapshotPath = join(here, "__snapshots__", "gallery.png");

describe("gallery", () => {
  let vite: ViteDevServer | undefined;
  let browser: Browser | undefined;
  let port = 0;

  beforeAll(async () => {
    port = await freePort();
    vite = await createViteServer({
      configFile: join(here, "..", "vite.config.ts"),
      server: { host: "127.0.0.1", port, strictPort: true },
    });
    await vite.listen();
    browser = await chromium.launch({
      executablePath: chromePath(),
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--force-device-scale-factor=1",
        "--font-render-hinting=none",
      ],
    });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await vite?.close();
  });

  it("matches the visual snapshot and Approve sends only the proposal id", async () => {
    if (browser === undefined) {
      throw new Error("Browser did not start");
    }
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
    const expectedTotal = shown(formatZaMoney(977500n));
    await page.waitForFunction((text) => {
      const node = document.querySelector("[data-testid='proposal-total']");
      const value = node?.textContent ?? "";
      return value.replaceAll("\u00A0", " ").replaceAll("\u202F", " ") === text;
    }, expectedTotal);
    await page.getByText("Check the tax invoice title.").waitFor();
    const shot = await page.screenshot({ fullPage: true });
    if (process.env.UPDATE_SNAPSHOTS === "1") {
      mkdirSync(dirname(snapshotPath), { recursive: true });
      writeFileSync(snapshotPath, shot);
    }
    const expected = readFileSync(snapshotPath);
    expect(Buffer.compare(shot, expected)).toBe(0);

    await page
      .locator("[data-proposal-id='p_7Kq2'] [data-action='approve']")
      .click();
    const last = page.getByTestId("last-action");
    await last.waitFor();
    await expectText(last, "Approve");
    const label = await last.innerText();
    expect(label).toContain("p_7Kq2");
    expect(label).not.toContain("977500");
    expect(shown(label)).not.toContain(expectedTotal);
    await page.close();
  }, 60_000);
});

async function expectText(
  locator: { innerText: () => Promise<string> },
  text: string,
): Promise<void> {
  const value = await locator.innerText();
  expect(value).toContain(text);
}

function shown(value: string): string {
  return value.replaceAll("\u00A0", " ").replaceAll("\u202F", " ");
}

function chromePath(): string {
  const found = spawnSync("which", ["google-chrome"], { encoding: "utf8" });
  const path = found.stdout.trim();
  if (found.status !== 0 || path.length === 0) {
    throw new Error("google-chrome is not installed");
  }
  return path;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("Could not reserve a port"));
        return;
      }
      const reserved = address.port;
      server.close(() => resolve(reserved));
    });
  });
}
