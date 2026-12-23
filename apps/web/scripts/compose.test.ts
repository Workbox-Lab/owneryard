import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("compose files", () => {
  const core = readFileSync(join(root, "docker/compose.yml"), "utf8");
  const bigcapital = readFileSync(
    join(root, "docker/compose.bigcapital.yml"),
    "utf8",
  );
  const ollama = readFileSync(join(root, "docker/compose.ollama.yml"), "utf8");
  const backup = readFileSync(join(root, "docker/backup.sh"), "utf8");

  it("defines the core services, Postgres 18.7, and the optional profile", () => {
    expect(core).toContain("postgres:18.7-alpine");
    expect(core).toContain("redis:8-alpine");
    expect(core).toContain("profiles: [whatsapp]");
    for (const service of [
      "web:",
      "mcp:",
      "whatsapp:",
      "worker:",
      "postgres:",
      "redis:",
    ]) {
      expect(core).toContain(service);
    }
  });

  it("pulls pinned Bigcapital images and leaves auto-update out", () => {
    expect(bigcapital).toContain("bigcapitalhq/server:v0.25.52");
    expect(bigcapital).toContain("bigcapitalhq/webapp:v0.25.52");
    expect(bigcapital).not.toContain("containrrr/watchtower");
    expect(bigcapital).toContain("BIGCAPITAL_PROXY_BIND:-0.0.0.0");
    expect(bigcapital).toContain("BIGCAPITAL_ENV_FILE:-./bigcapital.env");
    expect(bigcapital).not.toContain("bigcapitalhq/server:latest");
    expect(bigcapital).not.toContain("bigcapitalhq/webapp:latest");
    expect(bigcapital).not.toMatch(/^\s*build:/m);
    for (const service of [
      "bigcapital-proxy:",
      "bigcapital-webapp:",
      "bigcapital-server:",
      "bigcapital-migration:",
      "bigcapital-mysql:",
      "bigcapital-redis:",
      "bigcapital-gotenberg:",
      "bigcapital-garage:",
      "bigcapital-clickhouse:",
    ]) {
      expect(bigcapital).toContain(service);
    }
  });

  it("pins the local model image", () => {
    expect(ollama).toContain("ollama/ollama:0.40.21");
    expect(ollama).not.toContain(":latest");
  });

  it("backs up Postgres, documents, and the Bigcapital database", () => {
    expect(backup).toContain("pg_dump");
    expect(backup).toContain("documents");
    expect(backup).toContain("mysqldump");
  });
});
