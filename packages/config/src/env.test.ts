import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ConfigError,
  envSchema,
  featureFlags,
  loadConfig,
  PRODUCT_NAME,
  redactConfig,
} from "./index.js";

const SENTINEL_SECRET = "sentinel-master-key-do-not-log";

function validEnv(
  overrides: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    APP_BASE_URL: "https://books.example.co.za",
    DATABASE_URL: "postgres://tallyhand:change-me@postgres:5432/tallyhand",
    POSTGRES_PASSWORD: "change-me",
    REDIS_URL: "redis://redis:6379",
    DOCUMENT_STORE: "local",
    DOCUMENT_DIR: "/data/documents",
    MASTER_KEY: SENTINEL_SECRET,
    BETTER_AUTH_SECRET: "better-auth-secret-value",
    INTERNAL_JWT_SECRET: "internal-jwt-secret-value",
    LEDGER_PROVIDER: "bigcapital",
    BIGCAPITAL_BASE_URL: "http://bigcapital-server:3000",
    ...overrides,
  };
}

describe("PRODUCT_NAME", () => {
  it("is the working name", () => {
    expect(PRODUCT_NAME).toBe("Owneryard");
  });
});

describe("featureFlags", () => {
  it("maps the phase switches", () => {
    expect(
      featureFlags({ whatsappEnabled: true, mcpPublicEnabled: false }),
    ).toEqual({ whatsapp: true, mcpPublic: false });
  });
});

describe("loadConfig", () => {
  it("parses a minimal environment and applies policy defaults", () => {
    const config = loadConfig(validEnv());

    expect(config.PRODUCT_NAME).toBe(PRODUCT_NAME);
    expect(config.features).toEqual({ whatsapp: false, mcpPublic: false });
    expect(config.WHATSAPP_ENABLED).toBe(false);
    expect(config.MCP_PUBLIC_ENABLED).toBe(false);
    expect(config.APPROVAL_EXPIRY_DAYS).toBe(7);
    expect(config.WA_APPROVE_MAX_CENTS).toBe(5000000n);
    expect(config.EXTRACTION_MIN_CONFIDENCE).toBe(0.85);
    expect(config.BULK_APPROVE_MIN_CONFIDENCE).toBe(0.9);
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.OLLAMA_BASE_URL).toBe("http://ollama:11434/v1");
    expect(config.S3_REGION).toBe("af-south-1");
    expect(config.LLM_CHAT_API_KEY).toBeUndefined();
  });

  it("reads process.env when no object is passed", () => {
    const snapshot = { ...process.env };
    for (const key of Object.keys(process.env)) {
      delete process.env[key];
    }
    Object.assign(process.env, validEnv());
    try {
      expect(loadConfig().NODE_ENV).toBe("test");
    } finally {
      for (const key of Object.keys(process.env)) {
        delete process.env[key];
      }
      Object.assign(process.env, snapshot);
    }
  });

  it("fails when a required variable is missing and does not echo secrets", () => {
    const env = validEnv();
    delete env.DATABASE_URL;

    expect(() => loadConfig(env)).toThrow(ConfigError);
    try {
      loadConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).not.toContain(SENTINEL_SECRET);
      expect((error as Error).message).toContain("DATABASE_URL");
    }
  });

  it("rejects a product name that differs from the constant", () => {
    expect(() => loadConfig(validEnv({ PRODUCT_NAME: "Other" }))).toThrow(
      ConfigError,
    );
  });

  it("requires document directory for local storage and S3 fields for s3", () => {
    expect(() => loadConfig(validEnv({ DOCUMENT_DIR: undefined }))).toThrow(
      /DOCUMENT_DIR/,
    );

    expect(() =>
      loadConfig(
        validEnv({
          DOCUMENT_STORE: "s3",
          DOCUMENT_DIR: undefined,
          S3_BUCKET: "slips",
        }),
      ),
    ).toThrow(/S3_ENDPOINT/);

    const s3 = loadConfig(
      validEnv({
        DOCUMENT_STORE: "s3",
        DOCUMENT_DIR: undefined,
        S3_ENDPOINT: "https://s3.af-south-1.amazonaws.com",
        S3_BUCKET: "slips",
        S3_ACCESS_KEY_ID: "access-key-id",
        S3_SECRET_ACCESS_KEY: "secret-access-key",
      }),
    );
    expect(s3.DOCUMENT_STORE).toBe("s3");
  });

  it("requires WhatsApp settings only when the feature is on", () => {
    expect(() => loadConfig(validEnv({ WHATSAPP_ENABLED: "true" }))).toThrow(
      /WHATSAPP_ACCESS_TOKEN/,
    );

    const enabled = loadConfig(
      validEnv({
        WHATSAPP_ENABLED: "true",
        WHATSAPP_GRAPH_VERSION: "v23.0",
        WHATSAPP_PHONE_NUMBER_ID: "123",
        WHATSAPP_BUSINESS_ACCOUNT_ID: "456",
        WHATSAPP_ACCESS_TOKEN: "whatsapp-access-token",
        WHATSAPP_APP_SECRET: "whatsapp-app-secret",
        WHATSAPP_VERIFY_TOKEN: "whatsapp-verify-token",
        WHATSAPP_DISPLAY_NUMBER: "27821234567",
      }),
    );
    expect(enabled.features.whatsapp).toBe(true);
  });

  it("requires the public MCP URL only when the feature is on", () => {
    const disabled = loadConfig(validEnv({ MCP_PUBLIC_URL: undefined }));
    expect(disabled.features.mcpPublic).toBe(false);

    expect(() =>
      loadConfig(
        validEnv({ MCP_PUBLIC_ENABLED: "true", MCP_PUBLIC_URL: undefined }),
      ),
    ).toThrow(/MCP_PUBLIC_URL/);

    const enabled = loadConfig(
      validEnv({
        MCP_PUBLIC_ENABLED: "true",
        MCP_PUBLIC_URL: "https://books.example.co.za/mcp",
      }),
    );
    expect(enabled.features.mcpPublic).toBe(true);
  });
});

describe("redactConfig", () => {
  it("removes secrets and database userinfo", () => {
    const config = loadConfig(
      validEnv({
        BIGCAPITAL_API_KEY: "bc_live_secret",
        LLM_CHAT_API_KEY: "sk-chat-secret",
        MCP_TOKEN: "mcp-bearer-secret",
      }),
    );
    const redacted = redactConfig(config);
    const serialised = JSON.stringify(redacted);

    expect(redacted.MASTER_KEY).toBe("[redacted]");
    expect(redacted.POSTGRES_PASSWORD).toBe("[redacted]");
    expect(redacted.BIGCAPITAL_API_KEY).toBe("[redacted]");
    expect(redacted.LLM_CHAT_API_KEY).toBe("[redacted]");
    expect(redacted.MCP_TOKEN).toBe("[redacted]");
    expect(redacted.DATABASE_URL).toBe(
      "postgres://[redacted]@postgres:5432/tallyhand",
    );
    expect(redacted.WA_APPROVE_MAX_CENTS).toBe("5000000");
    expect(serialised).not.toContain(SENTINEL_SECRET);
    expect(serialised).not.toContain("change-me");
    expect(serialised).not.toContain("bc_live_secret");
    expect(redacted.features).toEqual(config.features);
    expect(redacted.APP_BASE_URL).toBe(config.APP_BASE_URL);
  });
});

describe(".env.example", () => {
  it("lists every variable the schema knows", () => {
    const examplePath = resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../.env.example",
    );
    const keys: string[] = [];
    for (const line of readFileSync(examplePath, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) {
        continue;
      }
      const match = /^([A-Z][A-Z0-9_]*)=/.exec(trimmed);
      const key = match?.[1];
      if (key === undefined) {
        throw new Error(`Unparsed .env.example line: ${trimmed}`);
      }
      keys.push(key);
    }

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.sort()).toEqual(Object.keys(envSchema.shape).sort());
  });
});
