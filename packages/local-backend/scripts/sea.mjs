/* global console, process */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
mkdirSync(dist, { recursive: true });
const bundle = join(dist, "sea-bundle.cjs");

await esbuild.build({
  entryPoints: [join(root, "src/main.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundle,
  logLevel: "info",
});

const config = join(dist, "sea-config.json");
writeFileSync(
  config,
  JSON.stringify(
    {
      main: bundle,
      output: join(dist, "owneryard-local"),
      disableExperimentalSEAWarning: true,
    },
    null,
    2,
  ),
);

const built = spawnSync(process.execPath, ["--build-sea", config], {
  stdio: "inherit",
});
if (built.status !== 0) {
  console.error(
    "node --build-sea did not produce a sidecar. The desktop starts node with dist/main.js instead.",
  );
  process.exit(built.status ?? 1);
}

const dataDir = join(dist, "sea-smoke");
mkdirSync(dataDir, { recursive: true });
const smoke = spawnSync(join(dist, "owneryard-local"), [], {
  env: {
    ...process.env,
    LOCAL_HOST: "127.0.0.1",
    LOCAL_PORT: "0",
    LOCAL_TOKEN: "sea-smoke",
    LOCAL_DATA_DIR: dataDir,
  },
  timeout: 15_000,
  encoding: "utf8",
});
const output = `${smoke.stdout ?? ""}${smoke.stderr ?? ""}`;
if (!output.includes("listening http://127.0.0.1:")) {
  console.error(
    "node --build-sea produced a binary that does not listen. PGlite's wasm and the SQL migrations use import.meta.url, which this blob does not provide. The desktop starts node with dist/main.js instead.",
  );
  if (output.trim().length > 0) {
    console.error(output.trim().split("\n").slice(0, 8).join("\n"));
  }
  process.exit(1);
}
