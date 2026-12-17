import * as z from "zod";

import { featureFlags, type FeatureFlags } from "./flags.js";
import { PRODUCT_NAME } from "./product.js";

const HTTP_PROTOCOLS = new Set(["http:", "https:"]);
const POSTGRES_PROTOCOLS = new Set(["postgres:", "postgresql:"]);
const REDIS_PROTOCOLS = new Set(["redis:", "rediss:"]);

const SECRET_FIELDS = [
  "POSTGRES_PASSWORD",
  "MASTER_KEY",
  "BETTER_AUTH_SECRET",
  "INTERNAL_JWT_SECRET",
  "BIGCAPITAL_API_KEY",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "LLM_CHAT_API_KEY",
  "LLM_VISION_API_KEY",
  "LLM_TRANSCRIBE_API_KEY",
  "LLM_CHEAP_API_KEY",
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_VERIFY_TOKEN",
  "MCP_TOKEN",
] as const;

type SecretField = (typeof SECRET_FIELDS)[number];

/** One environment validation failure, with the secret values removed. */
export type ConfigIssue = {
  path: string;
  message: string;
};

/**
 * Thrown when environment parsing fails.
 *
 * The message lists paths and reasons. Values from the supplied environment
 * are scrubbed so secrets are not logged.
 */
export class ConfigError extends Error {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(
      `Invalid environment configuration:\n${issues
        .map((issue) => `- ${issue.path}: ${issue.message}`)
        .join("\n")}`,
    );
    this.name = "ConfigError";
    this.issues = issues;
  }
}

function trimToUndefined(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function withDefault(fallback: string) {
  return (value: unknown): unknown => {
    const trimmed = trimToUndefined(value);
    return trimmed === undefined ? fallback : trimmed;
  };
}

function urlWithProtocols(
  protocols: ReadonlySet<string>,
  message: string,
): z.ZodType<string> {
  return z.string(message).refine((value) => {
    try {
      return protocols.has(new URL(value).protocol);
    } catch {
      return false;
    }
  }, message);
}

function requiredUrl(protocols: ReadonlySet<string>, message: string) {
  return z.preprocess(trimToUndefined, urlWithProtocols(protocols, message));
}

function optionalUrl(protocols: ReadonlySet<string>, message: string) {
  return z.preprocess(
    trimToUndefined,
    urlWithProtocols(protocols, message).optional(),
  );
}

function requiredText(message: string) {
  return z.preprocess(trimToUndefined, z.string(message).min(1, message));
}

function optionalText() {
  return z.preprocess(trimToUndefined, z.string().min(1).optional());
}

function boolFlag(fallback: "true" | "false") {
  return z.preprocess(
    withDefault(fallback),
    z.stringbool({
      truthy: ["true"],
      falsy: ["false"],
      case: "insensitive",
    }),
  );
}

function positiveInt(fallback: string, message: string) {
  return z.preprocess(
    withDefault(fallback),
    z
      .string(message)
      .regex(/^[1-9]\d*$/, message)
      .transform((value) => Number(value)),
  );
}

function cents(fallback: string, message: string) {
  return z.preprocess(
    withDefault(fallback),
    z
      .string(message)
      .regex(/^\d+$/, message)
      .transform((value) => BigInt(value)),
  );
}

function unitInterval(fallback: string, message: string) {
  return z.preprocess(
    withDefault(fallback),
    z.string(message).transform((value, ctx) => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        ctx.addIssue(message);
        return z.NEVER;
      }
      return parsed;
    }),
  );
}

function optionalProvider() {
  return z.preprocess(
    trimToUndefined,
    z.enum(["openai-compatible", "anthropic", "ollama"]).optional(),
  );
}

function optionalDisplayNumber() {
  return z.preprocess(
    trimToUndefined,
    z
      .string(
        "WHATSAPP_DISPLAY_NUMBER must be digits only, without a leading +",
      )
      .regex(
        /^\d{7,15}$/,
        "WHATSAPP_DISPLAY_NUMBER must be digits only, without a leading +",
      )
      .optional(),
  );
}

function requirePresent(
  ctx: z.core.$RefinementCtx,
  value: string | undefined,
  path: string,
  message: string,
): void {
  if (value === undefined || value.length === 0) {
    ctx.addIssue({ code: "custom", path: [path], message });
  }
}

/**
 * Environment schema from the build plan. Empty strings count as unset.
 * Missing required variables fail the parse.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(
      ["development", "test", "production"],
      "NODE_ENV must be development, test, or production",
    ),
    APP_BASE_URL: requiredUrl(
      HTTP_PROTOCOLS,
      "APP_BASE_URL must be an http(s) URL",
    ),
    PRODUCT_NAME: z.preprocess(
      withDefault(PRODUCT_NAME),
      z.literal(PRODUCT_NAME, `PRODUCT_NAME must be ${PRODUCT_NAME}`),
    ),
    DATABASE_URL: requiredUrl(
      POSTGRES_PROTOCOLS,
      "DATABASE_URL must be a postgres:// URL",
    ),
    POSTGRES_PASSWORD: requiredText("POSTGRES_PASSWORD is required"),
    REDIS_URL: requiredUrl(REDIS_PROTOCOLS, "REDIS_URL must be a redis:// URL"),
    DOCUMENT_STORE: z.enum(
      ["local", "s3"],
      "DOCUMENT_STORE must be local or s3",
    ),
    DOCUMENT_DIR: optionalText(),
    S3_ENDPOINT: optionalUrl(
      HTTP_PROTOCOLS,
      "S3_ENDPOINT must be an http(s) URL",
    ),
    S3_BUCKET: optionalText(),
    S3_ACCESS_KEY_ID: optionalText(),
    S3_SECRET_ACCESS_KEY: optionalText(),
    S3_REGION: z.preprocess(withDefault("af-south-1"), z.string().min(1)),
    MASTER_KEY: requiredText("MASTER_KEY is required"),
    BETTER_AUTH_SECRET: requiredText("BETTER_AUTH_SECRET is required"),
    INTERNAL_JWT_SECRET: requiredText("INTERNAL_JWT_SECRET is required"),
    LEDGER_PROVIDER: z.enum(
      ["bigcapital"],
      "LEDGER_PROVIDER must be bigcapital",
    ),
    BIGCAPITAL_BASE_URL: requiredUrl(
      HTTP_PROTOCOLS,
      "BIGCAPITAL_BASE_URL must be an http(s) URL",
    ),
    BIGCAPITAL_API_KEY: optionalText(),
    LLM_CHAT_PROVIDER: optionalProvider(),
    LLM_CHAT_BASE_URL: optionalUrl(
      HTTP_PROTOCOLS,
      "LLM_CHAT_BASE_URL must be an http(s) URL",
    ),
    LLM_CHAT_API_KEY: optionalText(),
    LLM_CHAT_MODEL: optionalText(),
    LLM_VISION_PROVIDER: optionalProvider(),
    LLM_VISION_BASE_URL: optionalUrl(
      HTTP_PROTOCOLS,
      "LLM_VISION_BASE_URL must be an http(s) URL",
    ),
    LLM_VISION_API_KEY: optionalText(),
    LLM_VISION_MODEL: optionalText(),
    LLM_TRANSCRIBE_PROVIDER: optionalProvider(),
    LLM_TRANSCRIBE_BASE_URL: optionalUrl(
      HTTP_PROTOCOLS,
      "LLM_TRANSCRIBE_BASE_URL must be an http(s) URL",
    ),
    LLM_TRANSCRIBE_API_KEY: optionalText(),
    LLM_TRANSCRIBE_MODEL: optionalText(),
    LLM_CHEAP_PROVIDER: optionalProvider(),
    LLM_CHEAP_BASE_URL: optionalUrl(
      HTTP_PROTOCOLS,
      "LLM_CHEAP_BASE_URL must be an http(s) URL",
    ),
    LLM_CHEAP_API_KEY: optionalText(),
    LLM_CHEAP_MODEL: optionalText(),
    OLLAMA_BASE_URL: z.preprocess(
      withDefault("http://ollama:11434/v1"),
      urlWithProtocols(
        HTTP_PROTOCOLS,
        "OLLAMA_BASE_URL must be an http(s) URL",
      ),
    ),
    WHATSAPP_ENABLED: boolFlag("false"),
    WHATSAPP_GRAPH_VERSION: optionalText(),
    WHATSAPP_PHONE_NUMBER_ID: optionalText(),
    WHATSAPP_BUSINESS_ACCOUNT_ID: optionalText(),
    WHATSAPP_ACCESS_TOKEN: optionalText(),
    WHATSAPP_APP_SECRET: optionalText(),
    WHATSAPP_VERIFY_TOKEN: optionalText(),
    WHATSAPP_DISPLAY_NUMBER: optionalDisplayNumber(),
    MCP_PUBLIC_URL: optionalUrl(
      HTTP_PROTOCOLS,
      "MCP_PUBLIC_URL must be an http(s) URL",
    ),
    MCP_PUBLIC_ENABLED: boolFlag("false"),
    MCP_TOKEN: optionalText(),
    APPROVAL_EXPIRY_DAYS: positiveInt(
      "7",
      "APPROVAL_EXPIRY_DAYS must be a positive integer",
    ),
    WA_APPROVE_MAX_CENTS: cents(
      "5000000",
      "WA_APPROVE_MAX_CENTS must be an integer number of cents",
    ),
    EXTRACTION_MIN_CONFIDENCE: unitInterval(
      "0.85",
      "EXTRACTION_MIN_CONFIDENCE must be a number from 0 to 1",
    ),
    BULK_APPROVE_MIN_CONFIDENCE: unitInterval(
      "0.90",
      "BULK_APPROVE_MIN_CONFIDENCE must be a number from 0 to 1",
    ),
    LOG_LEVEL: z.preprocess(withDefault("info"), z.string().min(1)),
  })
  .superRefine((env, ctx) => {
    switch (env.DOCUMENT_STORE) {
      case "local":
        requirePresent(
          ctx,
          env.DOCUMENT_DIR,
          "DOCUMENT_DIR",
          "DOCUMENT_DIR is required when DOCUMENT_STORE=local",
        );
        break;
      case "s3":
        requirePresent(
          ctx,
          env.S3_ENDPOINT,
          "S3_ENDPOINT",
          "S3_ENDPOINT is required when DOCUMENT_STORE=s3",
        );
        requirePresent(
          ctx,
          env.S3_BUCKET,
          "S3_BUCKET",
          "S3_BUCKET is required when DOCUMENT_STORE=s3",
        );
        requirePresent(
          ctx,
          env.S3_ACCESS_KEY_ID,
          "S3_ACCESS_KEY_ID",
          "S3_ACCESS_KEY_ID is required when DOCUMENT_STORE=s3",
        );
        requirePresent(
          ctx,
          env.S3_SECRET_ACCESS_KEY,
          "S3_SECRET_ACCESS_KEY",
          "S3_SECRET_ACCESS_KEY is required when DOCUMENT_STORE=s3",
        );
        break;
      default: {
        const unexpected: never = env.DOCUMENT_STORE;
        ctx.addIssue({
          code: "custom",
          path: ["DOCUMENT_STORE"],
          message: `Unsupported DOCUMENT_STORE: ${String(unexpected)}`,
        });
      }
    }

    if (env.WHATSAPP_ENABLED) {
      requirePresent(
        ctx,
        env.WHATSAPP_GRAPH_VERSION,
        "WHATSAPP_GRAPH_VERSION",
        "WHATSAPP_GRAPH_VERSION is required when WHATSAPP_ENABLED=true",
      );
      requirePresent(
        ctx,
        env.WHATSAPP_PHONE_NUMBER_ID,
        "WHATSAPP_PHONE_NUMBER_ID",
        "WHATSAPP_PHONE_NUMBER_ID is required when WHATSAPP_ENABLED=true",
      );
      requirePresent(
        ctx,
        env.WHATSAPP_BUSINESS_ACCOUNT_ID,
        "WHATSAPP_BUSINESS_ACCOUNT_ID",
        "WHATSAPP_BUSINESS_ACCOUNT_ID is required when WHATSAPP_ENABLED=true",
      );
      requirePresent(
        ctx,
        env.WHATSAPP_ACCESS_TOKEN,
        "WHATSAPP_ACCESS_TOKEN",
        "WHATSAPP_ACCESS_TOKEN is required when WHATSAPP_ENABLED=true",
      );
      requirePresent(
        ctx,
        env.WHATSAPP_APP_SECRET,
        "WHATSAPP_APP_SECRET",
        "WHATSAPP_APP_SECRET is required when WHATSAPP_ENABLED=true",
      );
      requirePresent(
        ctx,
        env.WHATSAPP_VERIFY_TOKEN,
        "WHATSAPP_VERIFY_TOKEN",
        "WHATSAPP_VERIFY_TOKEN is required when WHATSAPP_ENABLED=true",
      );
      requirePresent(
        ctx,
        env.WHATSAPP_DISPLAY_NUMBER,
        "WHATSAPP_DISPLAY_NUMBER",
        "WHATSAPP_DISPLAY_NUMBER is required when WHATSAPP_ENABLED=true",
      );
    }

    if (env.MCP_PUBLIC_ENABLED) {
      requirePresent(
        ctx,
        env.MCP_PUBLIC_URL,
        "MCP_PUBLIC_URL",
        "MCP_PUBLIC_URL is required when MCP_PUBLIC_ENABLED=true",
      );
    }
  });

/** Parsed environment plus feature flags. */
export type AppConfig = z.output<typeof envSchema> & {
  features: FeatureFlags;
};

type Loggable<T> = T extends bigint
  ? string
  : T extends object
    ? { [Key in keyof T]: Loggable<T[Key]> }
    : T;

type RedactedValue<Key extends keyof AppConfig> = Key extends SecretField
  ? "[redacted]" | undefined
  : Loggable<AppConfig[Key]>;

/** `AppConfig` with secret fields replaced so it can be logged. */
export type RedactedConfig = {
  [Key in keyof AppConfig]: RedactedValue<Key>;
};

function scrub(message: string, env: NodeJS.ProcessEnv): string {
  let scrubbed = message;
  for (const value of Object.values(env)) {
    if (typeof value === "string" && value.length >= 8) {
      scrubbed = scrubbed.split(value).join("[redacted]");
    }
  }
  return scrubbed;
}

function issuesFromError(
  error: z.ZodError,
  env: NodeJS.ProcessEnv,
): ConfigIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join(".") || "(root)",
    message: scrub(issue.message, env),
  }));
}

/**
 * Parse environment variables and fail if required ones are missing.
 *
 * Defaults to `process.env`. Pass an object in tests.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(issuesFromError(parsed.error, env));
  }

  return {
    ...parsed.data,
    features: featureFlags({
      whatsappEnabled: parsed.data.WHATSAPP_ENABLED,
      mcpPublicEnabled: parsed.data.MCP_PUBLIC_ENABLED,
    }),
  };
}

function redactDatabaseUrl(url: string): string {
  return url.replace(/\/\/([^@/]+)@/, "//[redacted]@");
}

function toLoggable(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }
  return value;
}

/** Copy of the config safe to log. Secret fields and the database userinfo are removed. */
export function redactConfig(config: AppConfig): RedactedConfig {
  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    redacted[key] = toLoggable(value);
  }
  for (const field of SECRET_FIELDS) {
    const value = redacted[field];
    if (typeof value === "string" && value.length > 0) {
      redacted[field] = "[redacted]";
    }
  }
  if (typeof redacted.DATABASE_URL === "string") {
    redacted.DATABASE_URL = redactDatabaseUrl(redacted.DATABASE_URL);
  }
  return redacted as RedactedConfig;
}
