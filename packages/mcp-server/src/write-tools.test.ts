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

import type { CallerContext } from "./context.js";
import { buildServer, runTool } from "./server.js";

const MUTATING = new Set<string>([
  "ensureAccount",
  "ensureTaxRate",
  "createCustomer",
  "createInvoice",
  "sendInvoice",
  "recordPayment",
  "createExpense",
  "attachDocument",
  "importBankLines",
  "categorise",
  "match",
  "createReconciliation",
  "lockPeriod",
]);

describe("write tools", () => {
  it("creates proposals without writing the ledger until approve", async () => {
    const writes: string[] = [];
    const { ctx, commits, customerId, invoiceId, bankAccountId } =
      await fixture(writes);
    writes.length = 0;
    commits.length = 0;

    const matched = await runTool(ctx, "find_or_create_customer", {
      name: "Northwind",
    });
    expect(matched.isError).not.toBe(true);
    expect(matched.structuredContent).toMatchObject({
      customer_id: customerId,
    });
    expect(ctx.proposals.list({ businessId: ctx.businessId })).toEqual([]);
    const unmatched = await runTool(ctx, "find_or_create_customer", {
      name: "Nobody",
    });
    expect(unmatched.structuredContent).toMatchObject({
      kind: "create_customer",
      status: "pending",
    });

    const created = await runTool(ctx, "create_customer", {
      display_name: "Southwind",
      email: "south@example.com",
    });
    expect(created.isError).not.toBe(true);
    expect(created.structuredContent).toMatchObject({
      kind: "create_customer",
      status: "pending",
    });
    const customerProposal = record(created.structuredContent);

    const invoice = await runTool(ctx, "create_invoice", {
      customer_id: customerId,
      lines: [
        {
          description: "Signs",
          quantity: 2,
          unit_price_cents: 50_000,
          tax_code: "OUT",
        },
      ],
      invoice_date: "2026-03-02",
      due_date: "2026-03-16",
    });
    expect(invoice.isError).not.toBe(true);
    expect(invoice.structuredContent).toMatchObject({
      kind: "create_invoice",
      status: "pending",
      total_cents: 116_000,
    });
    expect(record(invoice.structuredContent).warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "DUPLICATE_SUSPECTED" }),
      ]),
    );

    const sent = await runTool(ctx, "send_invoice", {
      invoice_id: invoiceId,
      channel: "email",
    });
    expect(sent.structuredContent).toMatchObject({
      kind: "send_invoice",
      status: "pending",
    });

    const payment = await runTool(ctx, "record_payment", {
      invoice_id: invoiceId,
      amount_cents: 1_000,
      date: "2026-03-20",
      deposit_account_id: bankAccountId,
    });
    expect(payment.structuredContent).toMatchObject({
      kind: "record_payment",
      status: "pending",
    });

    const expense = await runTool(ctx, "record_expense", {
      date: "2026-03-20",
      payee: "Paper",
      paid_from_account_id: bankAccountId,
      lines: [
        {
          account_id: bankAccountId,
          amount_cents: 2_000,
          tax_code: "OUT",
          description: "Paper",
        },
      ],
    });
    expect(expense.structuredContent).toMatchObject({
      kind: "record_expense",
      status: "pending",
    });

    const slip = await runTool(ctx, "record_expense_from_slip", {
      document_id: "doc-1",
      paid_from_account_id: bankAccountId,
      overrides: {
        date: "2026-03-20",
        supplier: "Paper",
        total_cents: 2_000,
        tax_code: "OUT",
      },
    });
    expect(slip.structuredContent).toMatchObject({
      kind: "record_expense",
      status: "pending",
    });

    const imported = await runTool(ctx, "import_bank_csv", {
      bank_account_id: bankAccountId,
      upload_id: "file-1",
      lines: [
        {
          date: "2026-03-02",
          description: "Deposit",
          amount_cents: 1_000,
        },
      ],
    });
    expect(imported.structuredContent).toMatchObject({
      kind: "bank_import",
      status: "pending",
      total_cents: 0,
      preview: {
        parsed_count: 1,
        duplicate_count: 1,
        new_count: 0,
        balance_check: "unavailable",
      },
    });

    const fromFile = await runTool(ctx, "import_bank_csv", {
      bank_account_id: bankAccountId,
      upload_id: "file-2",
      content: "When,What,Amt,Bal\n2026-04-01,Coffee,12.50,12.50\n",
      column_map: {
        date: "When",
        description: "What",
        amount: "Amt",
        balance: "Bal",
        date_order: "YMD",
        decimal_mark: ".",
      },
    });
    expect(fromFile.isError).not.toBe(true);
    expect(fromFile.structuredContent).toMatchObject({
      kind: "bank_import",
      status: "pending",
      total_cents: 1_250,
      preview: {
        profile: "generic",
        parsed_count: 1,
        duplicate_count: 0,
        new_count: 1,
        balance_check: "ok",
        opening_cents: 0,
        closing_cents: 1_250,
        lines: [
          {
            date: "2026-04-01",
            description: "Coffee",
            amount_cents: 1_250,
            duplicate: false,
          },
        ],
      },
    });

    const categorised = await runTool(ctx, "categorise_transactions", {
      bank_account_id: bankAccountId,
      suggestions: [
        {
          transaction_id: "line-1",
          account_id: bankAccountId,
          tax_code: "OUT",
        },
      ],
    });
    expect(categorised.structuredContent).toMatchObject({
      kind: "categorise_batch",
      status: "pending",
    });

    const reconciliation = await runTool(ctx, "reconcile", {
      bank_account_id: bankAccountId,
      statement_end_date: "2026-03-31",
      statement_closing_balance_cents: 1_000,
    });
    expect(reconciliation.structuredContent).toMatchObject({
      kind: "reconcile",
      status: "pending",
    });

    const filed = await runTool(ctx, "mark_vat201_filed", {
      draft_id: "draft-1",
      sars_reference: "ref-1",
      filed_on: "2026-03-20",
    });
    expect(filed.structuredContent).toMatchObject({
      kind: "vat201_filed",
      status: "pending",
    });

    const note = await runTool(ctx, "add_note", {
      target: "invoice",
      target_id: invoiceId,
      text: "Checked",
    });
    expect(note.isError).not.toBe(true);
    expect(note.structuredContent).toMatchObject({
      target: "invoice",
      target_id: invoiceId,
    });

    const updated = await runTool(ctx, "update_proposal", {
      proposal_id: String(customerProposal.proposal_id),
      patch: { display_name: "Southwind Ltd" },
    });
    expect(updated.structuredContent).toMatchObject({
      kind: "create_customer",
      status: "pending",
    });

    expect(writes).toEqual([]);
    expect(commits).toEqual([]);

    const owner = await connect(ctx);
    const names = (await owner.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("create_invoice");
    expect(names).not.toContain("approve_proposal");
    expect(names).not.toContain("reject_proposal");
    await owner.close();

    const staff = await runTool(
      { ...ctx, caller: { userId: "staff", role: "staff", channel: "mcp" } },
      "reconcile",
      {
        bank_account_id: bankAccountId,
        statement_end_date: "2026-03-31",
        statement_closing_balance_cents: 1_000,
      },
    );
    expect(staff.structuredContent).toMatchObject({ code: "FORBIDDEN" });

    const accountant = await runTool(
      {
        ...ctx,
        caller: { userId: "accountant", role: "accountant", channel: "mcp" },
      },
      "create_invoice",
      {
        customer_id: customerId,
        lines: [
          {
            description: "Signs",
            quantity: 1,
            unit_price_cents: 1,
            tax_code: "OUT",
          },
        ],
      },
    );
    expect(accountant.structuredContent).toMatchObject({ code: "FORBIDDEN" });
    expect(writes).toEqual([]);
    expect(commits).toEqual([]);

    const approved = await runTool(ctx, "approve_proposal", {
      proposal_id: String(record(updated.structuredContent).proposal_id),
      preview_hash: String(record(updated.structuredContent).preview_hash),
    });
    expect(approved.isError).not.toBe(true);
    expect(approved.structuredContent).toMatchObject({ status: "committed" });
    expect(commits).toEqual(["create_customer"]);
    expect(writes).toEqual(["createCustomer"]);
  });
});

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("Expected an object");
  }
  return value as Record<string, unknown>;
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

async function fixture(writes: string[]): Promise<{
  ctx: CallerContext;
  commits: string[];
  customerId: string;
  invoiceId: string;
  bankAccountId: string;
}> {
  const ledger = watchLedger(
    createMemoryLedger({ orgName: "North", baseCurrency: "EUR" }),
    writes,
  );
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
        if (request.kind === "create_customer") {
          const name = request.ledgerPayload.name;
          await ledger.createCustomer(
            {
              name: typeof name === "string" ? name : "Customer",
              email:
                typeof request.ledgerPayload.email === "string"
                  ? request.ledgerPayload.email
                  : null,
            },
            request.reference,
          );
        }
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
  const caller: Caller = { userId: "owner", role: "owner", channel: "mcp" };
  const ctx: CallerContext = {
    caller,
    businessId: "business-1",
    profile: {
      name: "North",
      vatNo: null,
      vatCategory: null,
      basis: "accrual",
      timezone: "UTC",
    },
    ledger,
    pack: pack(),
    proposals,
    audit,
    now: () => new Date("2026-03-20T00:00:00.000Z"),
  };
  return {
    ctx,
    commits,
    customerId: customer.id,
    invoiceId: invoice.id,
    bankAccountId: bank.id,
  };
}

function watchLedger(ledger: LedgerAdapter, writes: string[]): LedgerAdapter {
  return new Proxy(ledger, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof prop !== "string" || typeof value !== "function") {
        return value;
      }
      if (!MUTATING.has(prop)) {
        return value.bind(target);
      }
      return (...args: unknown[]) => {
        writes.push(prop);
        return (value as (...inner: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

function pack(): CountryPack {
  return {
    code: "XX",
    currency: "EUR",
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
    deadlines: () => [],
    format: {
      money: (minor) => minor.toString(),
      parseMoney: (input) => BigInt(input),
    },
    bankProfiles: () => [],
  };
}
