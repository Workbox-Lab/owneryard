/* global console, process */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { hoistHiddenPackages, materializeLinks } from "./materialize-links.mjs";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(desktop, "../..");
const dest = join(desktop, "src-tauri/resources/local-backend");
const appDir = join(dest, "app");
const nodeDest = join(dest, "bin/node");

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("pnpm", ["--filter", "@tallyhand/local-backend...", "build"], repo);

rmSync(dest, { recursive: true, force: true });
mkdirSync(join(dest, "bin"), { recursive: true });
cpSync(process.execPath, nodeDest);
chmodSync(nodeDest, 0o755);

run(
  "pnpm",
  ["--filter", "@tallyhand/local-backend", "deploy", "--prod", appDir],
  repo,
);

const migrationsFrom = join(repo, "packages/db/migrations");
const migrationsTo = join(appDir, "node_modules/@tallyhand/db/migrations");
if (!existsSync(migrationsFrom)) {
  console.error("The database migrations folder is missing.");
  process.exit(1);
}
rmSync(migrationsTo, { recursive: true, force: true });
mkdirSync(dirname(migrationsTo), { recursive: true });
cpSync(migrationsFrom, migrationsTo, { recursive: true });

materializeLinks(appDir);
hoistHiddenPackages(appDir);
materializeLinks(appDir);

if (!existsSync(join(appDir, "dist/main.js"))) {
  console.error("The packed local backend is missing dist/main.js.");
  process.exit(1);
}

if (!existsSync(join(appDir, "node_modules/@tallyhand/config/package.json"))) {
  console.error("The packed local backend is missing @tallyhand/config.");
  process.exit(1);
}

if (
  !existsSync(join(appDir, "node_modules/@tallyhand/bank-import/package.json"))
) {
  console.error("The packed local backend is missing @tallyhand/bank-import.");
  process.exit(1);
}

writeFileSync(
  join(dest, "PACKED"),
  "Bundled Node and local backend. Do not commit this folder.\n",
);
