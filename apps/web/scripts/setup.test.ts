import { randomUUID } from "node:crypto";

import { zaPack } from "@tallyhand/country-za";
import { createRepositories, openDatabase } from "@tallyhand/db";
import { createMemoryLedger } from "@tallyhand/ledger";
import postgres from "postgres";
import { beforeAll, describe, expect, it } from "vitest";

import { collectAnswers, runSetup, SetupError } from "./setup.ts";

const databaseUrl = setupDatabaseUrl();
const masterKey = Buffer.alloc(32, 7).toString("base64");

describe("tallyhand setup", () => {
  beforeAll(async () => {
    await ensureDatabase(databaseUrl);
  });

  it("reads answers from the environment before prompting", async () => {
    const asked: string[] = [];
    const answers = await collectAnswers(
      {
        SETUP_OWNER_EMAIL: "owner@example.com",
        SETUP_OWNER_NAME: "Ada",
        SETUP_BUSINESS_NAME: "Signage",
        BIGCAPITAL_BASE_URL: "http://ledger.example",
        BIGCAPITAL_API_KEY: "bc_test",
      },
      (label) => {
        asked.push(label);
        return Promise.resolve("");
      },
    );
    expect(asked).toEqual([]);
    expect(answers.bigcapitalApiKey).toBe("bc_test");
  });

  it("verifies the organisation, seeds the pack, and stores the key sealed", async () => {
    const email = `owner-${randomUUID()}@example.com`;
    const calls: { url: string; authorization: string | null }[] = [];
    const ledger = createMemoryLedger({
      orgName: "Signage",
      baseCurrency: zaPack.currency,
    });
    const result = await runSetup({
      databaseUrl,
      masterKey,
      answers: {
        ownerEmail: email,
        ownerName: "Ada",
        businessName: "Signage",
        bigcapitalUrl: "http://bigcapital.example/api",
        bigcapitalApiKey: "bc_secret",
      },
      openLedger: () => ledger,
      fetchImpl: (input, init) => {
        const headers = new Headers(init?.headers);
        calls.push({
          url: String(input),
          authorization: headers.get("authorization"),
        });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              metadata: {
                name: "Signage",
                base_currency: zaPack.currency,
                organization_id: "org-1",
              },
            }),
            { status: 200 },
          ),
        );
      },
    });
    expect(calls).toEqual([
      {
        url: "http://bigcapital.example/api/organization/current",
        authorization: "Bearer bc_secret",
      },
    ]);
    expect(result.taxRateCount).toBe(zaPack.taxCodes().length);
    expect(result.accountCount).toBe(zaPack.ledgerAccounts().length);
    expect(await ledger.listTaxRates()).toHaveLength(zaPack.taxCodes().length);
    expect(
      (await ledger.listAccounts()).map((account) => account.name),
    ).toEqual(zaPack.ledgerAccounts().map((account) => account.name));
    const database = openDatabase(databaseUrl);
    try {
      const repositories = createRepositories(database.db);
      const tax = await repositories.taxCodes.get(result.businessId, "SR");
      expect(tax?.rateBp).toBe(1500);
      expect(tax?.ledgerTaxRateId).toBeTruthy();
      const mapping = await repositories.ledgerMappings.get(
        result.businessId,
        "account",
        "vat-output",
      );
      expect(mapping?.ledgerId).toBeTruthy();
      const connections = await repositories.ledgerConnections.listForBusiness(
        result.businessId,
      );
      const secretId = connections[0]?.apiKeySecretId;
      expect(secretId).toBeTruthy();
      const secret = await repositories.secrets.getForBusiness(
        result.businessId,
        secretId ?? "",
      );
      expect(secret?.ciphertext).not.toContain("bc_secret");
    } finally {
      await database.close();
    }
    await runSetup({
      databaseUrl,
      masterKey,
      answers: {
        ownerEmail: email,
        ownerName: "Ada",
        businessName: "Signage",
        bigcapitalUrl: "http://bigcapital.example/api",
        bigcapitalApiKey: "bc_secret",
      },
      openLedger: () => ledger,
      fetchImpl: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              metadata: {
                name: "Signage",
                base_currency: zaPack.currency,
                organization_id: "org-1",
              },
            }),
            { status: 200 },
          ),
        ),
    });
    const again = openDatabase(databaseUrl);
    try {
      const repositories = createRepositories(again.db);
      const connections = await repositories.ledgerConnections.listForBusiness(
        result.businessId,
      );
      expect(connections).toHaveLength(1);
    } finally {
      await again.close();
    }
  });

  it("stops before ledger writes when the currency is not the pack currency", async () => {
    let opened = false;
    await expect(
      runSetup({
        databaseUrl,
        masterKey,
        answers: {
          ownerEmail: `other-${randomUUID()}@example.com`,
          ownerName: "Ada",
          businessName: "Other",
          bigcapitalUrl: "http://bigcapital.example",
          bigcapitalApiKey: "bc_other",
        },
        openLedger: () => {
          opened = true;
          return createMemoryLedger({
            orgName: "Other",
            baseCurrency: zaPack.currency,
          });
        },
        fetchImpl: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                metadata: { name: "Other", base_currency: "USD" },
              }),
              { status: 200 },
            ),
          ),
      }),
    ).rejects.toBeInstanceOf(SetupError);
    expect(opened).toBe(false);
  });
});

function setupDatabaseUrl(): string {
  const base = new URL(
    process.env.DATABASE_URL ??
      "postgres://tallyhand:tallyhand@127.0.0.1:5432/tallyhand_test",
  );
  base.pathname = "/tallyhand_setup";
  return base.toString();
}

function adminUrl(url: string): string {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  return admin.toString();
}

async function ensureDatabase(url: string): Promise<void> {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error("Unexpected database name");
  }
  const sql = postgres(adminUrl(url), { max: 1 });
  try {
    const existing = await sql`
      SELECT 1 FROM pg_database WHERE datname = ${name}
    `;
    if (existing.length === 0) {
      await sql.unsafe(`CREATE DATABASE ${name}`);
    }
  } finally {
    await sql.end();
  }
}
