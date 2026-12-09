import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import {
  MemoryAuditLog,
  ProposalBook,
  type Caller,
  type CountryPack,
  type ReturnKind,
} from "@tallyhand/core";
import { createMemoryLedger, type LedgerAdapter } from "@tallyhand/ledger";
import { describe, expect, it } from "vitest";

import { buildServer, runTool, type CallerContext } from "./server.js";

const READ_TOOLS = [
  "get_business_profile",
  "find_customer",
  "list_invoices",
  "get_invoice",
  "list_accounts",
  "list_tax_codes",
  "list_bank_accounts",
  "list_unreconciled_transactions",
  "report_profit_loss",
  "report_cash_flow",
  "report_balance_sheet",
  "report_aged_receivables",
  "report_vat_summary",
  "list_deadlines",
  "list_proposals",
  "get_proposal",
  "get_audit_log",
] as const;

const MODEL_WRITE_TOOLS = [
  "find_or_create_customer",
  "create_customer",
  "create_invoice",
  "send_invoice",
  "record_payment",
  "record_expense_from_slip",
  "record_expense",
  "import_bank_csv",
  "categorise_transactions",
  "reconcile",
  "mark_vat201_filed",
  "update_proposal",
  "add_note",
] as const;

const HUMAN_TOOLS = ["approve_proposal", "reject_proposal"] as const;

function caller(role: Caller["role"]): Caller {
  return { userId: role, role, channel: "mcp" };
}

function pack(currency: string): CountryPack {
  return {
    code: "XX",
    currency,
    vatRates: () => [{ id: "standard", rateBp: 1600 }],
    taxCodes: () => [
      {
        code: "OUT",
        name: "Output",
        direction: "output",
        rateBp: 1600,
        returnField: "1",
      },
    ],
    ledgerAccounts: () => [],
    invoiceRules: () => [],
    returnDraft(kind: ReturnKind): never {
      switch (kind) {
        case "VAT":
        case "PAYROLL":
          throw new Error(kind);
        default: {
          const unexpected: never = kind;
          throw new Error(String(unexpected));
        }
      }
    },
    deadlines: () => [{ kind: "return", due: "2026-04-07" }],
    format: {
      money: (minor) => minor.toString(),
      parseMoney: (input) => BigInt(input),
    },
    bankProfiles: () => [],
  };
}

async function fixture(role: Caller["role"]): Promise<{
  ctx: CallerContext;
  ledger: LedgerAdapter;
  commits: string[];
  invoiceId: string;
  bankAccountId: string;
  proposalId: string;
}> {
  const ledger = createMemoryLedger({ orgName: "North", baseCurrency: "EUR" });
  const rate = await ledger.ensureTaxRate({
    name: "Output",
    code: "OUT",
    rateBp: 1600,
    direction: "output",
  });
  const bank = await ledger.ensureAccount({
    name: "Bank",
    code: "1000",
    type: "asset",
    currency: "EUR",
    detailType: "bank",
  });
  const customer = await ledger.createCustomer(
    { name: "Northwind", email: "north@example.com" },
    "CUST-1",
  );
  const invoice = await ledger.createInvoice(
    {
      customerId: customer.id,
      invoiceDate: "2026-03-02",
      dueDate: "2026-03-16",
      currency: "EUR",
      inclusive: false,
      entries: [
        {
          description: "Signs",
          quantity: 2n,
          unitMinor: 50_000n,
          taxRateId: rate.id,
        },
      ],
    },
    "INV-1",
  );
  await ledger.importBankLines(
    bank.id,
    Buffer.from(
      "date,description,amount_minor\n2026-03-02,Deposit,1000\n",
      "utf8",
    ),
  );
  const commits: string[] = [];
  const audit = new MemoryAuditLog();
  const proposals = new ProposalBook({
    committer: {
      async commit(request) {
        commits.push(request.kind);
        return { ledgerRef: request.reference };
      },
    },
    audit,
    policy: () => ({
      writesPaused: false,
      staffApproveMaxMinor: 0n,
      twoPersonRule: false,
    }),
  });
  const proposal = await proposals.create({
    businessId: "business-1",
    caller: { userId: "owner", role: "owner", channel: "web" },
    kind: "create_invoice",
    input: { hours: "2" },
    ledgerPayload: {},
    preview: { description: "Signs" },
    totalMinor: 116_000n,
  });
  const ctx: CallerContext = {
    caller: caller(role),
    businessId: "business-1",
    profile: {
      name: "North",
      vatNo: null,
      vatCategory: null,
      basis: "accrual",
      timezone: "UTC",
    },
    ledger,
    pack: pack("EUR"),
    proposals,
    audit,
    now: () => new Date("2026-03-20T00:00:00.000Z"),
  };
  return {
    ctx,
    ledger,
    commits,
    invoiceId: invoice.id,
    bankAccountId: bank.id,
    proposalId: proposal.id,
  };
}

async function connect(ctx: CallerContext): Promise<Client> {
  const handler = createMcpHandler(() => buildServer(ctx));
  const transport = new StreamableHTTPClientTransport(
    new URL("http://127.0.0.1/mcp"),
    {
      fetch: (input, init) => handler.fetch(new Request(input, init)),
    },
  );
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

function record(value: unknown): Record<string, unknown> {
  expect(value).toEqual(expect.any(Object));
  if (typeof value !== "object" || value === null) {
    throw new Error("Expected an object");
  }
  return value as Record<string, unknown>;
}

describe("read tools", () => {
  it("lists tools for the role and hides human approvals", async () => {
    const owner = await connect((await fixture("owner")).ctx);
    const staff = await connect((await fixture("staff")).ctx);
    const accountant = await connect((await fixture("accountant")).ctx);
    const ownerNames = (await owner.listTools()).tools.map((tool) => tool.name);
    const staffNames = (await staff.listTools()).tools.map((tool) => tool.name);
    const accountantNames = (await accountant.listTools()).tools.map(
      (tool) => tool.name,
    );
    expect(new Set(ownerNames)).toEqual(
      new Set([...READ_TOOLS, ...MODEL_WRITE_TOOLS]),
    );
    expect(new Set(accountantNames)).toEqual(
      new Set([...READ_TOOLS, "add_note"]),
    );
    expect(new Set(staffNames)).toEqual(
      new Set([
        ...READ_TOOLS.filter((name) => name !== "get_audit_log"),
        ...MODEL_WRITE_TOOLS.filter(
          (name) => name !== "reconcile" && name !== "mark_vat201_filed",
        ),
      ]),
    );
    for (const name of HUMAN_TOOLS) {
      expect(ownerNames, name).not.toContain(name);
      expect(staffNames, name).not.toContain(name);
      expect(accountantNames, name).not.toContain(name);
    }
    expect(ownerNames).not.toContain("upload_document");
    await owner.close();
    await staff.close();
    await accountant.close();
  });

  it("reads the memory ledger and does not commit a proposal", async () => {
    const { ctx, commits, invoiceId, bankAccountId, proposalId } =
      await fixture("owner");
    const client = await connect(ctx);
    const profile = record(
      (await client.callTool({ name: "get_business_profile", arguments: {} }))
        .structuredContent,
    );
    expect(profile).toMatchObject({
      name: "North",
      base_currency: "EUR",
      timezone: "UTC",
      ledger_status: "ok",
    });
    const customers = record(
      (
        await client.callTool({
          name: "find_customer",
          arguments: { query: "north" },
        })
      ).structuredContent,
    );
    const found = customers.customers;
    expect(Array.isArray(found)).toBe(true);
    expect(found).toEqual([
      expect.objectContaining({
        display_name: "Northwind",
        match_score: 0.9,
      }),
    ]);
    const invoices = record(
      (await client.callTool({ name: "list_invoices", arguments: {} }))
        .structuredContent,
    );
    expect(invoices.invoices).toEqual([
      expect.objectContaining({
        invoice_id: invoiceId,
        status: "draft",
        total_cents: 116_000,
      }),
    ]);
    const invoice = record(
      (
        await client.callTool({
          name: "get_invoice",
          arguments: { invoice_id: invoiceId },
        })
      ).structuredContent,
    );
    expect(invoice).toMatchObject({
      invoice_id: invoiceId,
      net_cents: 100_000,
      tax_cents: 16_000,
      total_cents: 116_000,
    });
    const missing = await client.callTool({
      name: "get_invoice",
      arguments: { invoice_id: "missing" },
    });
    expect(missing.isError).toBe(true);
    expect(record(missing.structuredContent).code).toBe("NOT_FOUND");
    const accounts = record(
      (
        await client.callTool({
          name: "list_accounts",
          arguments: { type: "asset" },
        })
      ).structuredContent,
    );
    expect(accounts.accounts).toEqual([
      expect.objectContaining({ code: "1000", detail_type: "bank" }),
    ]);
    const taxCodes = record(
      (await client.callTool({ name: "list_tax_codes", arguments: {} }))
        .structuredContent,
    );
    expect(taxCodes.codes).toEqual([
      expect.objectContaining({
        code: "OUT",
        rate_bp: 1600,
        return_field: "1",
        ledger_tax_rate_id: expect.any(String),
      }),
    ]);
    const banks = record(
      (await client.callTool({ name: "list_bank_accounts", arguments: {} }))
        .structuredContent,
    );
    expect(banks.accounts).toEqual([
      expect.objectContaining({
        account_id: bankAccountId,
        unreconciled_count: 1,
      }),
    ]);
    const lines = record(
      (
        await client.callTool({
          name: "list_unreconciled_transactions",
          arguments: { bank_account_id: bankAccountId },
        })
      ).structuredContent,
    );
    expect(lines.transactions).toEqual([
      expect.objectContaining({ amount_cents: 1000, description: "Deposit" }),
    ]);
    const profit = record(
      (
        await client.callTool({
          name: "report_profit_loss",
          arguments: {
            from: "2026-03-01",
            to: "2026-03-31",
            compare: "previous_period",
          },
        })
      ).structuredContent,
    );
    expect(profit.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "income", amount_cents: 100_000 }),
      ]),
    );
    expect(profit.comparison).toEqual(expect.any(Object));
    for (const name of [
      "report_cash_flow",
      "report_balance_sheet",
      "report_aged_receivables",
    ] as const) {
      const report = await client.callTool({
        name,
        arguments:
          name === "report_cash_flow"
            ? { from: "2026-03-01", to: "2026-03-31" }
            : { as_of: "2026-03-31" },
      });
      expect(report.isError, name).not.toBe(true);
      expect(record(report.structuredContent).rows).toEqual(expect.any(Array));
    }
    const vat = record(
      (
        await client.callTool({
          name: "report_vat_summary",
          arguments: { from: "2026-03-01", to: "2026-03-31" },
        })
      ).structuredContent,
    );
    expect(vat.codes).toEqual([
      expect.objectContaining({ code: "OUT", amount_cents: 16_000 }),
    ]);
    const deadlines = record(
      (await client.callTool({ name: "list_deadlines", arguments: {} }))
        .structuredContent,
    );
    expect(deadlines.deadlines).toEqual([
      { kind: "return", due: "2026-04-07" },
    ]);
    const listed = record(
      (await client.callTool({ name: "list_proposals", arguments: {} }))
        .structuredContent,
    );
    expect(listed.proposals).toEqual([
      expect.objectContaining({
        proposal_id: proposalId,
        status: "pending",
        kind: "create_invoice",
      }),
    ]);
    const detail = record(
      (
        await client.callTool({
          name: "get_proposal",
          arguments: { proposal_id: proposalId },
        })
      ).structuredContent,
    );
    expect(detail.preview).toEqual({ description: "Signs" });
    expect(Array.isArray(detail.history)).toBe(true);
    const audit = record(
      (await client.callTool({ name: "get_audit_log", arguments: {} }))
        .structuredContent,
    );
    expect(audit.chain_valid).toBe(true);
    expect(commits).toEqual([]);
    const text = (
      await client.callTool({ name: "get_business_profile", arguments: {} })
    ).content[0];
    expect(text).toMatchObject({ type: "text" });
    await client.close();
  });

  it("refuses the audit log to staff even when the name is known", async () => {
    const { ctx } = await fixture("staff");
    const result = await runTool(ctx, "get_audit_log", {});
    expect(result.isError).toBe(true);
    expect(record(result.structuredContent).code).toBe("FORBIDDEN");
  });
});
