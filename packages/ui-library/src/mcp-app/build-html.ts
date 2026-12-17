import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

const appDir = dirname(fileURLToPath(import.meta.url));

/**
 * Compiles the proposal card view to one HTML file. Scripts and CSS are inlined.
 * The build is production so the file does not change with the test runner's
 * `NODE_ENV`.
 */
export async function buildProposalCardHtml(): Promise<string> {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    return await compileProposalCardHtml();
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
}

async function compileProposalCardHtml(): Promise<string> {
  const outDir = join(appDir, ".card-build");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  await build({
    configFile: false,
    root: appDir,
    base: "./",
    mode: "production",
    logLevel: "error",
    build: {
      outDir,
      emptyOutDir: true,
      cssCodeSplit: false,
      assetsInlineLimit: 1_000_000_000,
      modulePreload: false,
      rollupOptions: {
        input: join(appDir, "index.html"),
      },
    },
  });
  const html = inlineAssets(
    readFileSync(join(outDir, "index.html"), "utf8"),
    outDir,
  );
  rmSync(outDir, { recursive: true, force: true });
  return html;
}

function inlineAssets(html: string, outDir: string): string {
  const withStyles = html.replace(
    /<link\b([^>]*?)\bhref="([^"]+)"([^>]*)\/?>/g,
    (match: string) => {
      const href = /\bhref="([^"]+)"/.exec(match)?.[1];
      if (href === undefined || !/\brel="stylesheet"/.test(match)) {
        return match;
      }
      const css = readFileSync(assetPath(outDir, href), "utf8");
      return `<style>\n${css}\n</style>`;
    },
  );
  const withScripts = withStyles.replace(
    /<script\b([^>]*)\bsrc="([^"]+)"([^>]*)>\s*<\/script>/g,
    (_match, before: string, src: string, after: string) => {
      const code = readFileSync(assetPath(outDir, src), "utf8");
      return `<script${before}${after}>\n${code}\n</script>`;
    },
  );
  const shell = markupShell(withScripts);
  const external = [
    ...shell.matchAll(/<script\b[^>]*\bsrc=/g),
    ...shell.matchAll(/<link\b[^>]*\bhref=/g),
  ].map((match) => match[0]);
  if (external.length > 0) {
    throw new Error(
      `Proposal card HTML still references an external file: ${external.join(" ")}`,
    );
  }
  return withScripts;
}

/** Drops script and style bodies so a tag check ignores bundled source text. */
function markupShell(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
}

function assetPath(outDir: string, reference: string): string {
  const relative = reference.replace(/^\.\//, "");
  return join(outDir, relative);
}
