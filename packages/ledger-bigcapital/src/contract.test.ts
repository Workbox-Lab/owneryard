import { randomUUID } from "node:crypto";

import type { Caller } from "@tallyhand/core";
import { zaPack } from "@tallyhand/country-za";
import { LedgerError, type LedgerAdapter } from "@tallyhand/ledger";
import { describe, expect, it } from "vitest";

import { createBigcapitalLedger } from "./adapter.js";
import { majorToMinor } from "./money.js";
import { applyLedgerSetup, createLedgerSetupProposal } from "./setup.js";

/** OpenAPI example currency. The adapter does not name it. */
const EXAMPLE_CURRENCY = "USD";
const BASE_URL = process.env.BIGCAPITAL_URL ?? "http://127.0.0.1:3000";

const owner: Caller = {
  userId: "owner-1",
  role: "owner",
  channel: "test",
};

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function field(record: Json, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = text(record[name]);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function flag(record: Json, names: readonly string[]): boolean {
  return names.some((name) => record[name] === true);
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers?: Readonly<Record<string, string>>,
): Promise<Json> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const raw = await response.text();
  const payload: unknown = raw.length === 0 ? {} : JSON.parse(raw);
  if (!response.ok) {
    throw new Error(`${method} ${path} failed (${response.status}): ${raw}`);
  }
  return isRecord(payload) ? payload : {};
}

async function provision(currency: string, location: string): Promise<string> {
  const email = `m6-${randomUUID()}@example.com`;
  const password = "password123";
  const signup = await call("POST", "/api/auth/signup", {
    firstName: "Ada",
    lastName: "Book",
    email,
    password,
  });
  const signedIn = await call("POST", "/api/auth/signin", { email, password });
  const token = field(signedIn, ["access_token", "accessToken"]);
  const organizationId =
    field(signedIn, ["organization_id", "organizationId"]) ??
    field(signup, ["organization_id", "organizationId"]);
  if (token === undefined || organizationId === undefined) {
    throw new Error("Signup did not return a session");
  }
  const auth = {
    authorization: `Bearer ${token}`,
    "organization-id": organizationId,
  };
  const built = await call(
    "POST",
    "/api/organization/build",
    {
      name: "Contract books",
      location,
      baseCurrency: currency,
      timezone: "UTC",
      fiscalYear: "january",
      language: "en",
    },
    auth,
  );
  const data = isRecord(built.data) ? built.data : built;
  const jobId = field(data, ["job_id", "jobId"]);
  if (jobId === undefined) {
    throw new Error("Organization build did not return a job");
  }
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const job = await call(
      "GET",
      `/api/organization/build/${jobId}`,
      undefined,
      auth,
    );
    const current = await call(
      "GET",
      "/api/organization/current",
      undefined,
      auth,
    );
    const jobData = isRecord(job.data) ? job.data : job;
    if (
      flag(jobData, ["is_completed", "isCompleted"]) ||
      flag(current, ["is_ready", "isReady"])
    ) {
      break;
    }
    if (attempt === 89) {
      throw new Error("Organization build did not finish");
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
  }
  const generated = await call(
    "POST",
    "/api/api-keys/generate",
    { name: "contract" },
    auth,
  );
  const apiKey = field(generated, ["key"]);
  if (apiKey === undefined) {
    throw new Error("API key was not returned");
  }
  return apiKey;
}

async function dueMinor(apiKey: string, invoiceId: string): Promise<bigint> {
  const body = await call("GET", `/api/sale-invoices/${invoiceId}`, undefined, {
    authorization: `Bearer ${apiKey}`,
  });
  const due = body.due_amount ?? body.dueAmount;
  if (typeof due !== "number") {
    throw new Error("Invoice did not report an amount due");
  }
  return majorToMinor(due);
}

describe("HTTP adapter against Bigcapital", () => {
  let apiKey = "";
  let ledger: LedgerAdapter;
  let currency = "";
  let customerId = "";
  let outputRateId = "";
  let zeroRateId = "";
  let invoiceId = "";

  it("reads the organisation currency from the ledger", async () => {
    apiKey = await provision(EXAMPLE_CURRENCY, "US");
    ledger = createBigcapitalLedger({ baseUrl: BASE_URL, apiKey });
    const health = await ledger.health();
    expect(health.ok).toBe(true);
    expect(health.baseCurrency).toBe(EXAMPLE_CURRENCY);
    currency = health.baseCurrency ?? "";
  });

  it("creates an account once for the same code", async () => {
    const spec = {
      name: "Contract asset",
      code: "1900",
      type: "asset" as const,
      currency,
      detailType: "other-current-asset",
    };
    const created = await ledger.ensureAccount(spec);
    const again = await ledger.ensureAccount(spec);
    expect(again.id).toBe(created.id);
    expect(created.detailType).toBe("other-current-asset");
  });

  it("creates a tax rate once for the same code", async () => {
    const output = await ledger.ensureTaxRate({
      name: "Output 16",
      code: "OUT-16",
      rateBp: 1600,
      direction: "output",
    });
    const again = await ledger.ensureTaxRate({
      name: "Output 16",
      code: "OUT-16",
      rateBp: 1600,
      direction: "output",
    });
    const zero = await ledger.ensureTaxRate({
      name: "Zero",
      code: "OUT-0",
      rateBp: 0,
      direction: "output",
    });
    expect(again.id).toBe(output.id);
    expect(output.rateBp).toBe(1600);
    expect(zero.rateBp).toBe(0);
    outputRateId = output.id;
    zeroRateId = zero.id;
  });

  it("creates a customer once for the same reference", async () => {
    const created = await ledger.createCustomer(
      { name: "Northwind", email: "north@example.com" },
      "CUST-1",
    );
    const again = await ledger.createCustomer(
      { name: "Northwind", email: "north@example.com" },
      "CUST-1",
    );
    expect(again.id).toBe(created.id);
    expect(await ledger.findByReference("customer", "CUST-1")).toEqual({
      kind: "customer",
      id: created.id,
    });
    customerId = created.id;
  });

  it("posts an exclusive invoice in minor units", async () => {
    const invoice = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 2n,
            unitMinor: 50_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "INV-EX",
    );
    expect(invoice.netMinor).toBe(100_000n);
    expect(invoice.taxMinor).toBe(16_000n);
    expect(invoice.totalMinor).toBe(116_000n);
    const again = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 2n,
            unitMinor: 50_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "INV-EX",
    );
    expect(again.id).toBe(invoice.id);
    invoiceId = invoice.id;
  });

  it("posts an inclusive invoice in minor units", async () => {
    const invoice = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-03",
        dueDate: "2026-03-17",
        currency,
        inclusive: true,
        entries: [
          {
            description: "Inclusive sign",
            quantity: 1n,
            unitMinor: 116_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "INV-IN",
    );
    expect(invoice.netMinor).toBe(100_000n);
    expect(invoice.taxMinor).toBe(16_000n);
    expect(invoice.totalMinor).toBe(116_000n);
  });

  it("posts a zero-rate invoice with no tax", async () => {
    const invoice = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-04",
        dueDate: "2026-03-18",
        currency,
        inclusive: false,
        entries: [
          {
            description: "Zero rated",
            quantity: 1n,
            unitMinor: 10_000n,
            taxRateId: zeroRateId,
          },
        ],
      },
      "INV-ZERO",
    );
    expect(invoice.netMinor).toBe(10_000n);
    expect(invoice.taxMinor).toBe(0n);
    expect(invoice.totalMinor).toBe(10_000n);
  });

  it("delivers an invoice and records one payment for a reference", async () => {
    expect(await dueMinor(apiKey, invoiceId)).toBe(116_000n);
    const payment = await ledger.recordPayment(
      {
        customerId,
        invoiceId,
        date: "2026-03-05",
        amountMinor: 116_000n,
        currency,
      },
      "PAY-1",
    );
    const again = await ledger.recordPayment(
      {
        customerId,
        invoiceId,
        date: "2026-03-05",
        amountMinor: 116_000n,
        currency,
      },
      "PAY-1",
    );
    expect(again.id).toBe(payment.id);
    expect(payment.amountMinor).toBe(116_000n);
    expect(await dueMinor(apiKey, invoiceId)).toBe(0n);
    expect(await ledger.findByReference("payment", "PAY-1")).toEqual({
      kind: "payment",
      id: payment.id,
    });
  });

  it("splits an expense into a net line and a tax line", async () => {
    const expenseAccount = await ledger.ensureAccount({
      name: "Operations",
      code: "5100",
      type: "expense",
      currency,
      detailType: "expense",
    });
    const taxAccount = await ledger.ensureAccount({
      name: "Tax control",
      code: "5110",
      type: "expense",
      currency,
      detailType: "expense",
    });
    const expense = await ledger.createExpense(
      {
        payee: "Landlord",
        date: "2026-03-06",
        currency,
        inclusive: false,
        entries: [
          {
            accountId: expenseAccount.id,
            description: "Rent",
            amountMinor: 25_000n,
            taxRateId: outputRateId,
            taxAccountId: taxAccount.id,
          },
        ],
      },
      "EXP-1",
    );
    expect(expense.netMinor).toBe(25_000n);
    expect(expense.taxMinor).toBe(4_000n);
    expect(expense.totalMinor).toBe(29_000n);
    const again = await ledger.createExpense(
      {
        payee: "Landlord",
        date: "2026-03-06",
        currency,
        inclusive: false,
        entries: [
          {
            accountId: expenseAccount.id,
            description: "Rent",
            amountMinor: 25_000n,
            taxRateId: outputRateId,
            taxAccountId: taxAccount.id,
          },
        ],
      },
      "EXP-1",
    );
    expect(again.id).toBe(expense.id);
  });

  it("reads income from the profit and loss report", async () => {
    const report = await ledger.profitLoss({
      from: "2026-01-01",
      to: "2026-12-31",
    });
    const income = report.rows.find((row) => row.label === "Income");
    expect(income?.amountMinor).toBeGreaterThan(0n);
    expect(report.currency).toBe(currency);
  });

  it("reads sales tax after the invoice is delivered", async () => {
    const report = await ledger.salesTaxLiability({
      from: "2026-01-01",
      to: "2026-12-31",
    });
    expect(report.rows.some((row) => row.amountMinor === 16_000n)).toBe(true);
  });

  it("locks a date and still accepts a later one", async () => {
    const expenseAccount = await ledger.ensureAccount({
      name: "Operations",
      code: "5100",
      type: "expense",
      currency,
      detailType: "expense",
    });
    await ledger.lockPeriod("2026-03-10", "month closed");
    const line = {
      accountId: expenseAccount.id,
      description: "Rent",
      amountMinor: 1_000n,
      taxRateId: zeroRateId,
    };
    await expect(
      ledger.createExpense(
        {
          payee: "Landlord",
          date: "2026-03-01",
          currency,
          inclusive: false,
          entries: [line],
        },
        "EXP-LOCKED",
      ),
    ).rejects.toMatchObject({ name: "LedgerError", code: "LOCKED" });
    const later = await ledger.createExpense(
      {
        payee: "Landlord",
        date: "2026-03-20",
        currency,
        inclusive: false,
        entries: [line],
      },
      "EXP-OPEN",
    );
    expect(later.totalMinor).toBe(1_000n);
  });
});

describe("country pack setup", () => {
  it("writes the pack only after the proposal is approved", async () => {
    const apiKey = await provision(zaPack.currency, zaPack.code);
    const ledger = createBigcapitalLedger({ baseUrl: BASE_URL, apiKey });
    const code = zaPack.taxCodes()[0];
    const account = zaPack.ledgerAccounts()[0];
    if (code === undefined || account === undefined) {
      throw new Error("Country pack did not supply setup data");
    }
    const before = await ledger.listTaxRates();
    expect(before.some((rate) => rate.code === code.code)).toBe(false);
    const proposal = await createLedgerSetupProposal({
      ledger,
      pack: zaPack,
      businessId: "business-1",
      caller: owner,
    });
    expect(proposal.book.get(proposal.proposalId).status).toBe("pending");
    expect(
      (await ledger.listTaxRates()).some((rate) => rate.code === code.code),
    ).toBe(false);
    const approved = await proposal.book.approve(
      proposal.proposalId,
      proposal.previewHash,
      owner,
    );
    expect(approved.status).toBe("committed");
    const rates = await ledger.listTaxRates();
    expect(
      rates.some(
        (rate) => rate.code === code.code && rate.rateBp === code.rateBp,
      ),
    ).toBe(true);
    const accounts = await ledger.listAccounts();
    expect(accounts.some((item) => item.code === account.code)).toBe(true);
  });

  it("does not write when the ledger currency is not the pack currency", async () => {
    const apiKey = await provision(EXAMPLE_CURRENCY, "US");
    const ledger = createBigcapitalLedger({ baseUrl: BASE_URL, apiKey });
    const code = zaPack.taxCodes()[0];
    if (code === undefined) {
      throw new Error("Country pack did not supply a tax code");
    }
    await expect(applyLedgerSetup(ledger, zaPack)).rejects.toBeInstanceOf(
      LedgerError,
    );
    expect(
      (await ledger.listTaxRates()).some((rate) => rate.code === code.code),
    ).toBe(false);
    const proposal = await createLedgerSetupProposal({
      ledger,
      pack: zaPack,
      businessId: "business-1",
      caller: owner,
    });
    const approved = await proposal.book.approve(
      proposal.proposalId,
      proposal.previewHash,
      owner,
    );
    expect(approved.status).toBe("failed");
    expect(
      (await ledger.listTaxRates()).some((rate) => rate.code === code.code),
    ).toBe(false);
  });
});
