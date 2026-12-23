import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  checksumText,
  listArtifacts,
  parseMode,
  parsePlatform,
  planSigning,
} from "./signing";

function fixture(): string {
  const directory = mkdtempSync(join(tmpdir(), "tallyhand-sign-"));
  mkdirSync(join(directory, "appimage"));
  mkdirSync(join(directory, "appimage", "Tallyhand.AppDir"));
  mkdirSync(join(directory, "appimage", "tools"));
  writeFileSync(join(directory, "appimage", "app.AppImage"), "unsigned-app");
  writeFileSync(
    join(directory, "appimage", "Tallyhand.AppDir", "ignored.so"),
    "skip",
  );
  writeFileSync(
    join(directory, "appimage", "tools", "linuxdeploy.AppImage"),
    "tool",
  );
  writeFileSync(join(directory, "local-backend-sidecar"), "sidecar-bytes");
  return directory;
}

describe("desktop signing modes", () => {
  it("keeps test builds unsigned even when a checksum key is present", () => {
    const directory = fixture();
    const found = listArtifacts(directory);
    const plan = planSigning({
      mode: parseMode("test"),
      platform: parsePlatform("linux", "linux"),
      host: "linux",
      dryRun: false,
      installers: found.installers,
      sidecars: found.sidecars,
      env: { TALLYHAND_CHECKSUM_KEY: "should-not-sign" },
      directory,
    });
    expect(found.installers).toEqual(["appimage/app.AppImage"]);
    expect(found.sidecars).toEqual(["local-backend-sidecar"]);
    expect(plan.unsigned).toBe(true);
    expect(plan.commands).toEqual([]);
    expect(plan.message).toContain("Unsigned test build");
    expect(plan.checksums).toContain("appimage/app.AppImage");
    expect(plan.checksums).toContain("local-backend-sidecar");
    expect(plan.checksums).not.toContain("ignored.so");
    expect(plan.checksums).not.toContain("linuxdeploy.AppImage");
  });

  it("fails closed when production credentials are missing", () => {
    const directory = fixture();
    const found = listArtifacts(directory);
    expect(() =>
      planSigning({
        mode: parseMode("production"),
        platform: "linux",
        host: "linux",
        dryRun: true,
        installers: found.installers,
        sidecars: found.sidecars,
        env: {},
        directory,
      }),
    ).toThrow(/TALLYHAND_CHECKSUM_KEY/);
    expect(() =>
      planSigning({
        mode: "production",
        platform: "macos",
        host: "linux",
        dryRun: true,
        installers: found.installers,
        sidecars: found.sidecars,
        env: {},
        directory,
      }),
    ).toThrow(/APPLE_SIGNING_IDENTITY or APPLE_CERTIFICATE/);
    expect(() =>
      planSigning({
        mode: "production",
        platform: "windows",
        host: "win32",
        dryRun: true,
        installers: found.installers,
        sidecars: found.sidecars,
        env: {},
        directory,
      }),
    ).toThrow(/WINDOWS_CERTIFICATE or Azure/);
  });

  it("refuses production signing on the wrong operating system", () => {
    const directory = fixture();
    const found = listArtifacts(directory);
    expect(() =>
      planSigning({
        mode: "production",
        platform: "macos",
        host: "linux",
        dryRun: false,
        installers: found.installers,
        sidecars: found.sidecars,
        env: {
          APPLE_SIGNING_IDENTITY: "Developer ID Application: Example",
          APPLE_API_KEY: "KEY",
          APPLE_API_ISSUER: "issuer",
          APPLE_API_KEY_PATH: "/tmp/key.p8",
        },
        directory,
      }),
    ).toThrow(/must run on that operating system/);
  });

  it("signs macOS sidecars with the hardened runtime before notarisation", () => {
    const directory = fixture();
    const found = listArtifacts(directory);
    const plan = planSigning({
      mode: "production",
      platform: "macos",
      host: "linux",
      dryRun: true,
      installers: found.installers,
      sidecars: found.sidecars,
      env: {
        APPLE_SIGNING_IDENTITY: "Developer ID Application: Example",
        APPLE_API_KEY: "KEY",
        APPLE_API_ISSUER: "issuer",
        APPLE_API_KEY_PATH: "/tmp/key.p8",
      },
      directory,
    });
    expect(plan.commands[0]?.program).toBe("codesign");
    expect(plan.commands[0]?.args).toContain("runtime");
    expect(plan.commands[0]?.args.at(-1)).toBe("local-backend-sidecar");
    const programs = plan.commands.map((command) => command.program);
    expect(programs.indexOf("codesign")).toBeLessThan(
      programs.indexOf("xcrun"),
    );
    expect(
      plan.commands.some((command) => command.args.includes("stapler")),
    ).toBe(true);
    expect(plan.commands.some((command) => command.program === "spctl")).toBe(
      true,
    );
  });

  it("plans Windows sidecar and installer signatures", () => {
    const directory = fixture();
    const found = listArtifacts(directory);
    const plan = planSigning({
      mode: "production",
      platform: "windows",
      host: "linux",
      dryRun: true,
      installers: found.installers,
      sidecars: found.sidecars,
      env: {
        WINDOWS_CERTIFICATE: "/tmp/cert.pfx",
        WINDOWS_CERTIFICATE_PASSWORD: "unused",
      },
      directory,
    });
    expect(plan.commands.map((command) => command.args.at(-1))).toEqual([
      "local-backend-sidecar",
      "appimage/app.AppImage",
    ]);
    expect(plan.commands[0]?.args).toContain("/f");
    expect(plan.commands[0]?.args).toContain("/tmp/cert.pfx");
    expect(plan.commands[0]?.args.join(" ")).not.toContain("unused");
    expect(
      plan.commands.every((command) => command.program === "signtool"),
    ).toBe(true);
  });

  it("refuses a changed checksum", () => {
    const directory = fixture();
    const found = listArtifacts(directory);
    const first = checksumText(directory, found.installers);
    writeFileSync(join(directory, "appimage", "app.AppImage"), "changed");
    const second = checksumText(directory, listArtifacts(directory).installers);
    expect(second).not.toBe(first);
    expect(
      readFileSync(join(directory, "appimage", "app.AppImage"), "utf8"),
    ).toBe("changed");
  });

  it("rejects an unknown mode", () => {
    expect(() => parseMode("release")).toThrow(/test or production/);
  });
});
