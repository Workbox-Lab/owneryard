import { createCipheriv, randomBytes } from "node:crypto";

import { zaPack } from "@tallyhand/country-za";
import {
  createRepositories,
  migrateUp,
  openDatabase,
  seedBusiness,
  type Database,
} from "@tallyhand/db";
import type { LedgerAdapter } from "@tallyhand/ledger";
import { applyLedgerSetup } from "@tallyhand/ledger-bigcapital";

export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SetupError";
  }
}

export type SetupAnswers = {
  ownerEmail: string;
  ownerName: string;
  businessName: string;
  bigcapitalUrl: string;
  bigcapitalApiKey: string;
};

export type Organization = {
  name: string;
  baseCurrency: string;
  organizationId: string;
};

export type SetupResult = {
  businessId: string;
  userId: string;
  organization: Organization;
  taxRateCount: number;
  accountCount: number;
};

const PROMPTS = {
  ownerEmail: "Owner email: ",
  ownerName: "Owner name: ",
  businessName: "Business name: ",
  bigcapitalUrl: "Bigcapital URL: ",
  bigcapitalApiKey: "Bigcapital API key: ",
} as const;

/**
 * Reads setup answers from the environment, then from the prompt.
 * An empty value is missing.
 */
export async function collectAnswers(
  env: Readonly<Record<string, string | undefined>>,
  ask: (label: string) => Promise<string>,
): Promise<SetupAnswers> {
  return {
    ownerEmail: await value(env.SETUP_OWNER_EMAIL, PROMPTS.ownerEmail, ask),
    ownerName: await value(env.SETUP_OWNER_NAME, PROMPTS.ownerName, ask),
    businessName: await value(
      env.SETUP_BUSINESS_NAME,
      PROMPTS.businessName,
      ask,
    ),
    bigcapitalUrl: await value(
      env.BIGCAPITAL_BASE_URL,
      PROMPTS.bigcapitalUrl,
      ask,
    ),
    bigcapitalApiKey: await value(
      env.BIGCAPITAL_API_KEY,
      PROMPTS.bigcapitalApiKey,
      ask,
    ),
  };
}

/**
 * Migrates, creates the owner from the South Africa pack, checks
 * `GET /api/organization/current`, then seeds that pack's tax rates
 * and accounts. A ledger whose currency is not the pack currency stops
 * before those ledger writes.
 */
export async function runSetup(input: {
  databaseUrl: string;
  masterKey: string;
  answers: SetupAnswers;
  openLedger: (organization: Organization) => LedgerAdapter;
  fetchImpl?: typeof fetch;
}): Promise<SetupResult> {
  const key = decodeMasterKey(input.masterKey);
  await migrateUp(input.databaseUrl);
  const database = openDatabase(input.databaseUrl);
  try {
    const repositories = createRepositories(database.db);
    const owner = await ensureOwner(database.db, repositories, input.answers);
    const organization = await readOrganization(
      input.answers.bigcapitalUrl,
      input.answers.bigcapitalApiKey,
      input.fetchImpl ?? fetch,
    );
    if (organization.baseCurrency !== zaPack.currency) {
      throw new SetupError(
        `Blocking: the ledger base currency is ${organization.baseCurrency}. The country pack uses ${zaPack.currency}. Tax rates and accounts were not created.`,
      );
    }
    const ledger = input.openLedger(organization);
    const seeded = await applyLedgerSetup(ledger, zaPack);
    const codes = zaPack.taxCodes();
    const accounts = zaPack.ledgerAccounts();
    for (const [index, code] of codes.entries()) {
      const ledgerId = seeded.taxRateIds[index];
      if (ledgerId === undefined) {
        throw new SetupError(`Missing ledger id for tax code ${code.code}`);
      }
      await remember(
        repositories,
        owner.businessId,
        "tax_rate",
        code.code,
        ledgerId,
      );
      await repositories.taxCodes.setLedgerTaxRate(
        owner.businessId,
        code.code,
        ledgerId,
      );
    }
    for (const [index, account] of accounts.entries()) {
      const ledgerId = seeded.accountIds[index];
      if (ledgerId === undefined) {
        throw new SetupError(`Missing ledger id for account ${account.key}`);
      }
      await remember(
        repositories,
        owner.businessId,
        "account",
        account.key,
        ledgerId,
      );
    }
    await rememberConnection(
      repositories,
      owner.businessId,
      input.answers.bigcapitalUrl,
      input.answers.bigcapitalApiKey,
      organization.organizationId,
      key,
    );
    return {
      businessId: owner.businessId,
      userId: owner.userId,
      organization,
      taxRateCount: codes.length,
      accountCount: accounts.length,
    };
  } finally {
    await database.close();
  }
}

async function value(
  preset: string | undefined,
  label: string,
  ask: (label: string) => Promise<string>,
): Promise<string> {
  const fromEnv = preset?.trim();
  const answer =
    fromEnv !== undefined && fromEnv.length > 0
      ? fromEnv
      : (await ask(label)).trim();
  if (answer.length === 0) {
    throw new SetupError(`${label.trim()} is required`);
  }
  return answer;
}

type Repositories = ReturnType<typeof createRepositories>;

async function ensureOwner(
  db: Database,
  repositories: Repositories,
  answers: SetupAnswers,
): Promise<{ businessId: string; userId: string }> {
  const existing = await repositories.users.getByEmail(answers.ownerEmail);
  if (existing !== null) {
    const memberships = await repositories.memberships.listForUser(existing.id);
    const owned = memberships.find((membership) => membership.role === "owner");
    if (owned === undefined) {
      throw new SetupError(
        "That email already exists and is not an owner of a business",
      );
    }
    return { businessId: owned.businessId, userId: existing.id };
  }
  return seedBusiness(db, {
    pack: zaPack,
    businessName: answers.businessName,
    timezone: "Africa/Johannesburg",
    staffApproveMaxMinor: 500_000n,
    stepUpMinor: 5_000_000n,
    owner: { email: answers.ownerEmail, name: answers.ownerName },
  });
}

/** Confirms the ledger with `GET /api/organization/current`. */
export async function readOrganization(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<Organization> {
  const root = baseUrl
    .trim()
    .replace(/\/$/, "")
    .replace(/\/api$/, "");
  if (root.length === 0) {
    throw new SetupError("Bigcapital URL is required");
  }
  if (apiKey.trim().length === 0) {
    throw new SetupError("Bigcapital API key is required");
  }
  const response = await fetchImpl(`${root}/api/organization/current`, {
    headers: {
      accept: "application/json",
      authorization: `Bearer ${apiKey.trim()}`,
    },
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new SetupError(
      `GET /api/organization/current failed (${response.status})`,
    );
  }
  let parsed: unknown;
  try {
    parsed = raw.length === 0 ? {} : JSON.parse(raw);
  } catch {
    throw new SetupError("Organization response was not JSON");
  }
  return organizationOf(parsed);
}

function organizationOf(body: unknown): Organization {
  if (!isRecord(body)) {
    throw new SetupError("Organization response was empty");
  }
  const metadata = isRecord(body.metadata) ? body.metadata : {};
  const organization = isRecord(body.organization) ? body.organization : {};
  const data = isRecord(body.data) ? body.data : {};
  const baseCurrency =
    text(metadata.base_currency) ??
    text(metadata.baseCurrency) ??
    text(organization.base_currency) ??
    text(organization.baseCurrency) ??
    text(data.base_currency) ??
    text(data.baseCurrency);
  if (baseCurrency === undefined) {
    throw new SetupError(
      "Organization response did not include a base currency",
    );
  }
  const name =
    text(metadata.name) ??
    text(organization.name) ??
    text(data.name) ??
    "organization";
  const organizationId =
    text(metadata.organization_id) ??
    text(metadata.organizationId) ??
    text(metadata.id) ??
    text(organization.id) ??
    text(body.organization_id) ??
    text(body.organizationId) ??
    "current";
  return { name, baseCurrency, organizationId };
}

async function remember(
  repositories: Repositories,
  businessId: string,
  kind: "tax_rate" | "account",
  tallyhandKey: string,
  ledgerId: string,
): Promise<void> {
  const current = await repositories.ledgerMappings.get(
    businessId,
    kind,
    tallyhandKey,
  );
  if (current !== null) {
    return;
  }
  await repositories.ledgerMappings.insert({
    businessId,
    kind,
    tallyhandKey,
    ledgerId,
  });
}

async function rememberConnection(
  repositories: Repositories,
  businessId: string,
  baseUrl: string,
  apiKey: string,
  organizationId: string,
  key: Buffer,
): Promise<void> {
  const connections =
    await repositories.ledgerConnections.listForBusiness(businessId);
  const root = baseUrl.trim().replace(/\/$/, "");
  if (connections.some((connection) => connection.baseUrl === root)) {
    return;
  }
  const sealed = seal(key, apiKey.trim());
  const secret = await repositories.secrets.insert({
    businessId,
    kind: "bigcapital_api_key",
    ciphertext: sealed.ciphertext,
    nonce: sealed.nonce,
    keyVersion: 1,
  });
  await repositories.ledgerConnections.insert({
    businessId,
    provider: "bigcapital",
    baseUrl: root,
    apiKeySecretId: secret.id,
    organizationId,
    status: "connected",
    lastOkAt: new Date(),
  });
}

function seal(
  key: Buffer,
  plaintext: string,
): { ciphertext: string; nonce: string } {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    ciphertext: Buffer.concat([encrypted, cipher.getAuthTag()]).toString(
      "base64",
    ),
    nonce: nonce.toString("base64"),
  };
}

function decodeMasterKey(value: string): Buffer {
  const key = Buffer.from(value.trim(), "base64");
  if (key.length !== 32) {
    throw new SetupError("MASTER_KEY must be 32 bytes of base64");
  }
  return key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  return undefined;
}
