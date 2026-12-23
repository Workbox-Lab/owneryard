import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export type SigningMode = "test" | "production";
export type SigningPlatform = "linux" | "macos" | "windows";

export type SigningEnv = Record<string, string | undefined>;

export type PlannedCommand = {
  program: string;
  args: string[];
};

export type SigningPlan = {
  mode: SigningMode;
  platform: SigningPlatform;
  dryRun: boolean;
  unsigned: boolean;
  commands: PlannedCommand[];
  checksums: string;
  message: string;
};

const ARTIFACT_SUFFIXES = [".AppImage", ".deb", ".dmg", ".msi", ".exe"];

/** Accepts only the two documented modes. */
export function parseMode(value: string | undefined): SigningMode {
  switch (value) {
    case undefined:
    case "":
    case "test":
      return "test";
    case "production":
      return "production";
    default:
      throw new Error(
        "The signing mode must be test or production. No artifacts were signed.",
      );
  }
}

/** Accepts one platform, or the current host when omitted. */
export function parsePlatform(
  value: string | undefined,
  host: NodeJS.Platform,
): SigningPlatform {
  switch (value) {
    case undefined:
    case "":
    case "auto":
      return platformForHost(host);
    case "linux":
    case "macos":
    case "windows":
      return value;
    default:
      throw new Error(
        "The signing platform must be linux, macos, or windows. No artifacts were signed.",
      );
  }
}

export function platformForHost(host: NodeJS.Platform): SigningPlatform {
  switch (host) {
    case "darwin":
      return "macos";
    case "win32":
      return "windows";
    case "linux":
      return "linux";
    default:
      throw new Error(
        `Signing is not available on ${host}. No artifacts were signed.`,
      );
  }
}

/** Lists installer files and bundled sidecar binaries under a directory. */
export function listArtifacts(directory: string): {
  installers: string[];
  sidecars: string[];
} {
  const installers: string[] = [];
  const sidecars: string[] = [];
  walk(directory, directory, installers, sidecars);
  installers.sort();
  sidecars.sort();
  return { installers, sidecars };
}

/** SHA-256 lines for the given files. The order follows the file names. */
export function checksumText(directory: string, files: string[]): string {
  const lines = [...files].sort().map((file) => {
    const hash = createHash("sha256")
      .update(readFileSync(join(directory, file)))
      .digest("hex");
    return `${hash}  ${file}`;
  });
  return `${lines.join("\n")}\n`;
}

/**
 * Plans a signing run. Test mode writes checksums and signs nothing.
 * Production mode refuses to continue when a prerequisite is missing.
 */
export function planSigning(input: {
  mode: SigningMode;
  platform: SigningPlatform;
  host: NodeJS.Platform;
  dryRun: boolean;
  installers: string[];
  sidecars: string[];
  env: SigningEnv;
  directory: string;
}): SigningPlan {
  if (input.installers.length === 0) {
    throw new Error(
      "No installer artifacts were found, so nothing was signed.",
    );
  }
  const checksums = checksumText(input.directory, [
    ...input.sidecars,
    ...input.installers,
  ]);
  if (input.mode === "test") {
    return {
      mode: "test",
      platform: input.platform,
      dryRun: input.dryRun,
      unsigned: true,
      commands: [],
      checksums,
      message:
        "Unsigned test build. Checksums were written and nothing was signed.",
    };
  }
  assertProductionReady(input.platform, input.host, input.dryRun, input.env);
  const commands = productionCommands(
    input.platform,
    input.installers,
    input.sidecars,
    input.env,
  );
  return {
    mode: "production",
    platform: input.platform,
    dryRun: input.dryRun,
    unsigned: false,
    commands,
    checksums,
    message: input.dryRun
      ? "Production dry run. The commands were printed and nothing was signed."
      : "Production signing is ready.",
  };
}

export function writeChecksums(directory: string, checksums: string): string {
  const path = join(directory, "SHA256SUMS");
  writeFileSync(path, checksums);
  return path;
}

function walk(
  root: string,
  directory: string,
  installers: string[],
  sidecars: string[],
): void {
  for (const name of readdirSync(directory).sort()) {
    if (
      name === "SHA256SUMS" ||
      name === "SIGNING_FAILED" ||
      name === "tools"
    ) {
      continue;
    }
    const path = join(directory, name);
    const relativePath = relative(root, path);
    if (name.endsWith(".AppDir")) {
      continue;
    }
    if (statSync(path).isDirectory()) {
      if (name.endsWith(".app")) {
        installers.push(relativePath);
      }
      walk(root, path, installers, sidecars);
      continue;
    }
    if (ARTIFACT_SUFFIXES.some((suffix) => name.endsWith(suffix))) {
      installers.push(relativePath);
    } else if (isSidecar(name)) {
      sidecars.push(relativePath);
    }
  }
}

function isSidecar(name: string): boolean {
  return name.includes("sidecar") || name.includes("local-backend");
}

function assertProductionReady(
  platform: SigningPlatform,
  host: NodeJS.Platform,
  dryRun: boolean,
  env: SigningEnv,
): void {
  const missing = missingCredentials(platform, env);
  if (missing.length > 0) {
    throw new Error(
      `Production signing is missing ${missing.join(", ")}. Nothing was signed.`,
    );
  }
  if (!dryRun && platformForHost(host) !== platform) {
    throw new Error(
      `Production ${platform} signing must run on that operating system. Nothing was signed.`,
    );
  }
}

function missingCredentials(
  platform: SigningPlatform,
  env: SigningEnv,
): string[] {
  switch (platform) {
    case "macos":
      return missingMacos(env);
    case "windows":
      return missingWindows(env);
    case "linux":
      return present(env.TALLYHAND_CHECKSUM_KEY)
        ? []
        : ["TALLYHAND_CHECKSUM_KEY"];
    default: {
      const unreachable: never = platform;
      throw new Error(`Unexpected platform ${String(unreachable)}`);
    }
  }
}

function missingMacos(env: SigningEnv): string[] {
  const missing: string[] = [];
  if (!present(env.APPLE_SIGNING_IDENTITY) && !present(env.APPLE_CERTIFICATE)) {
    missing.push("APPLE_SIGNING_IDENTITY or APPLE_CERTIFICATE");
  }
  const apiKey =
    present(env.APPLE_API_KEY) &&
    present(env.APPLE_API_ISSUER) &&
    present(env.APPLE_API_KEY_PATH);
  const appleId =
    present(env.APPLE_ID) &&
    present(env.APPLE_PASSWORD) &&
    present(env.APPLE_TEAM_ID);
  if (!apiKey && !appleId) {
    missing.push("Apple notarisation credentials");
  }
  return missing;
}

function missingWindows(env: SigningEnv): string[] {
  const certificate =
    present(env.WINDOWS_CERTIFICATE) &&
    present(env.WINDOWS_CERTIFICATE_PASSWORD);
  const azure =
    present(env.AZURE_CLIENT_ID) &&
    present(env.AZURE_TENANT_ID) &&
    present(env.AZURE_CLIENT_SECRET);
  if (certificate || azure) {
    return [];
  }
  return ["WINDOWS_CERTIFICATE or Azure signing credentials"];
}

function productionCommands(
  platform: SigningPlatform,
  installers: string[],
  sidecars: string[],
  env: SigningEnv,
): PlannedCommand[] {
  switch (platform) {
    case "macos":
      return macosCommands(installers, sidecars, env);
    case "windows":
      return windowsCommands([...sidecars, ...installers], env);
    case "linux":
      return [
        {
          program: "gpg",
          args: [
            "--batch",
            "--yes",
            "--detach-sign",
            "--armor",
            "--local-user",
            env.TALLYHAND_CHECKSUM_KEY ?? "",
            "SHA256SUMS",
          ],
        },
      ];
    default: {
      const unreachable: never = platform;
      throw new Error(`Unexpected platform ${String(unreachable)}`);
    }
  }
}

function macosCommands(
  installers: string[],
  sidecars: string[],
  env: SigningEnv,
): PlannedCommand[] {
  const identity = env.APPLE_SIGNING_IDENTITY ?? "Developer ID Application";
  const commands: PlannedCommand[] = sidecars.map((sidecar) => ({
    program: "codesign",
    args: [
      "--force",
      "--options",
      "runtime",
      "--timestamp",
      "--sign",
      identity,
      sidecar,
    ],
  }));
  for (const installer of installers) {
    commands.push({
      program: "codesign",
      args: [
        "--force",
        "--options",
        "runtime",
        "--timestamp",
        "--sign",
        identity,
        installer,
      ],
    });
  }
  const notarize = present(env.APPLE_API_KEY)
    ? [
        "notarytool",
        "submit",
        "--wait",
        "--key",
        env.APPLE_API_KEY_PATH ?? "",
        "--key-id",
        env.APPLE_API_KEY ?? "",
        "--issuer",
        env.APPLE_API_ISSUER ?? "",
      ]
    : [
        "notarytool",
        "submit",
        "--wait",
        "--apple-id",
        env.APPLE_ID ?? "",
        "--team-id",
        env.APPLE_TEAM_ID ?? "",
      ];
  for (const installer of installers) {
    commands.push({
      program: "xcrun",
      args: [...notarize, installer],
    });
    commands.push({
      program: "xcrun",
      args: ["stapler", "staple", installer],
    });
    commands.push({
      program: "spctl",
      args: ["--assess", "--type", "execute", installer],
    });
    commands.push({
      program: "codesign",
      args: ["--verify", "--deep", "--strict", installer],
    });
  }
  return commands;
}

function windowsCommands(
  artifacts: string[],
  env: SigningEnv,
): PlannedCommand[] {
  if (present(env.AZURE_CLIENT_ID)) {
    return artifacts.map((artifact) => ({
      program: "artifact-signing-cli",
      args: [artifact],
    }));
  }
  const certificate = env.WINDOWS_CERTIFICATE ?? "";
  return artifacts.map((artifact) => ({
    program: "signtool",
    args: [
      "sign",
      "/f",
      certificate,
      "/fd",
      "SHA256",
      "/tr",
      "http://timestamp.digicert.com",
      artifact,
    ],
  }));
}

function present(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}
