import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  listArtifacts,
  parseMode,
  parsePlatform,
  planSigning,
  writeChecksums,
  type SigningEnv,
} from "../src/signing.ts";

const args = process.argv.slice(2);

function flag(name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) {
    return undefined;
  }
  return args[index + 1];
}

try {
  const dryRun = args.includes("--dry-run");
  const mode = parseMode(flag("--mode") ?? process.env.TALLYHAND_SIGNING_MODE);
  const platform = parsePlatform(
    flag("--platform") ?? process.env.TALLYHAND_SIGNING_PLATFORM,
    process.platform,
  );
  const artifacts =
    flag("--artifacts") ??
    process.env.TALLYHAND_SIGNING_ARTIFACTS ??
    "src-tauri/target/release/bundle";

  const found = listArtifacts(artifacts);
  const env: SigningEnv = { ...process.env };
  const plan = planSigning({
    mode,
    platform,
    host: process.platform,
    dryRun,
    installers: found.installers,
    sidecars: found.sidecars,
    env,
    directory: artifacts,
  });

  const checksumPath = writeChecksums(artifacts, plan.checksums);
  process.stdout.write(`${plan.message}\n`);
  process.stdout.write(`Checksums: ${checksumPath}\n`);
  for (const command of plan.commands) {
    process.stdout.write(`${command.program} ${command.args.join(" ")}\n`);
  }

  if (plan.unsigned || dryRun) {
    process.exit(0);
  }

  for (const command of plan.commands) {
    const result = spawnSync(command.program, command.args, {
      cwd: dirname(checksumPath),
      stdio: "inherit",
    });
    if (result.status !== 0) {
      writeFileSync(join(artifacts, "SIGNING_FAILED"), plan.message);
      process.exit(result.status ?? 1);
    }
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
