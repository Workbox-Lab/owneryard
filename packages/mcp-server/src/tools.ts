import { authorize, type Action } from "@tallyhand/core";
import type { Invoice, ReportQuery, ReportTable } from "@tallyhand/ledger";
import { z } from "zod";

import { previousPeriod, previousYear } from "./dates.js";
import type { CallerContext } from "./context.js";
import { cents, type ToolCallResult } from "./result.js";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const limit = z.number().int().min(1).max(100);

const proposalStatus = z.enum([
  "pending",
  "approved",
  "committed",
  "committed_with_mismatch",
  "failed",
  "superseded",
  "rejected",
  "expired",
  "verified",
]);

export type ToolDefinition = {
  name: string;
  description: string;
  action: Action;
  input: z.ZodType;
  readOnly: boolean;
  /** Human approval tools stay callable, but they are not offered to models. */
  listed: boolean;
  /** `handler` tools authorize with the proposal in hand, not before it is loaded. */
  gate: "before" | "handler";
  run: (ctx: CallerContext, args: unknown) => Promise<Record<string, unknown>>;
};

export const tools: readonly ToolDefinition[] = [
  defineTool({
    name: "get_business_profile",
    description: "Read the business profile and whether the ledger is up.",
    action: "read",
    input: z.object({}),
    async run(ctx) {
      const health = await ctx.ledger.health();
      return {
        name: ctx.profile.name,
        vat_no: ctx.profile.vatNo,
        vat_category: ctx.profile.vatCategory,
        basis: ctx.profile.basis,
        base_currency: health.baseCurrency ?? null,
        timezone: ctx.profile.timezone,
        ledger_status: health.ok ? "ok" : "unavailable",
      };
    },
  }),
  defineTool({
    name: "find_customer",
    description: "Find customers by name.",
    action: "read",
    input: z.object({
      query: z.string().trim().min(1),
      limit: limit.optional(),
    }),
    async run(ctx, args) {
      const cap = args.limit ?? 5;
      const rows = await ctx.ledger.findCustomers(args.query, cap);
      return {
        customers: rows.map((customer) => ({
          customer_id: customer.id,
          display_name: customer.name,
          email: customer.email,
          vat_no: null,
          match_score: matchScore(customer.name, args.query),
        })),
      };
    },
  }),
  defineTool({
    name: "list_invoices",
    description: "List invoice summaries.",
    action: "read",
    input: z.object({
      status: z.enum(["draft", "unpaid", "overdue", "paid"]).optional(),
      customer_id: z.string().min(1).optional(),
      from: day.optional(),
      to: day.optional(),
      limit: limit.optional(),
    }),
    async run(ctx, args) {
      const summaries = await ctx.ledger.listInvoices({
        ...(args.customer_id !== undefined
          ? { customerId: args.customer_id }
          : {}),
        ...(args.from !== undefined ? { from: args.from } : {}),
        ...(args.to !== undefined ? { to: args.to } : {}),
      });
      const today = businessDate(ctx);
      const invoices = [];
      for (const summary of summaries) {
        const invoice = await ctx.ledger.getInvoice(summary.id);
        const status = invoiceStatus(invoice, today);
        if (args.status !== undefined && status !== args.status) {
          continue;
        }
        invoices.push({
          invoice_id: invoice.id,
          reference: invoice.reference,
          customer_id: invoice.customerId,
          invoice_date: invoice.invoiceDate,
          currency: invoice.currency,
          status,
          total_cents: cents(invoice.totalMinor),
        });
      }
      return { invoices: invoices.slice(0, args.limit ?? 50) };
    },
  }),
  defineTool({
    name: "get_invoice",
    description: "Read one invoice, including its tax lines.",
    action: "read",
    input: z.object({ invoice_id: z.string().min(1) }),
    async run(ctx, args) {
      const invoice = await ctx.ledger.getInvoice(args.invoice_id);
      return {
        invoice_id: invoice.id,
        reference: invoice.reference,
        customer_id: invoice.customerId,
        invoice_date: invoice.invoiceDate,
        due_date: invoice.dueDate,
        currency: invoice.currency,
        inclusive: invoice.inclusive,
        status: invoiceStatus(invoice, businessDate(ctx)),
        net_cents: cents(invoice.netMinor),
        tax_cents: cents(invoice.taxMinor),
        total_cents: cents(invoice.totalMinor),
        lines: invoice.entries.map((entry) => ({
          description: entry.description,
          quantity: Number(entry.quantity),
          unit_price_cents: cents(entry.unitMinor),
          tax_rate_id: entry.taxRateId,
          net_cents: cents(entry.netMinor),
          tax_cents: cents(entry.taxMinor),
          total_cents: cents(entry.totalMinor),
        })),
      };
    },
  }),
  defineTool({
    name: "list_accounts",
    description: "List the chart of accounts.",
    action: "read",
    input: z.object({
      type: z
        .enum(["asset", "liability", "equity", "income", "expense"])
        .optional(),
    }),
    async run(ctx, args) {
      const accounts = await ctx.ledger.listAccounts(
        args.type === undefined ? undefined : { type: args.type },
      );
      return {
        accounts: accounts.map((account) => ({
          account_id: account.id,
          name: account.name,
          code: account.code,
          type: account.type,
          detail_type: account.detailType ?? null,
          currency: account.currency,
        })),
      };
    },
  }),
  defineTool({
    name: "list_tax_codes",
    description:
      "List the country pack's tax codes and the ledger tax rate for each code.",
    action: "read",
    input: z.object({}),
    async run(ctx) {
      const rates = await ctx.ledger.listTaxRates();
      return {
        codes: ctx.pack.taxCodes().map((code) => ({
          code: code.code,
          name: code.name,
          direction: code.direction,
          rate_bp: code.rateBp,
          return_field: code.returnField,
          ledger_tax_rate_id:
            rates.find((rate) => rate.code === code.code)?.id ?? null,
        })),
      };
    },
  }),
  defineTool({
    name: "list_bank_accounts",
    description: "List bank and cash accounts and how many lines are open.",
    action: "read",
    input: z.object({}),
    async run(ctx) {
      const accounts = await ctx.ledger.listAccounts({ type: "asset" });
      const banks = accounts.filter(
        (account) =>
          account.detailType === "bank" || account.detailType === "cash",
      );
      const rows = [];
      for (const account of banks) {
        const lines = await ctx.ledger.listUncategorised(account.id);
        rows.push({
          account_id: account.id,
          name: account.name,
          code: account.code,
          currency: account.currency,
          unreconciled_count: lines.length,
          last_import: null,
        });
      }
      return { accounts: rows };
    },
  }),
  defineTool({
    name: "list_unreconciled_transactions",
    description: "List uncategorised bank lines.",
    action: "read",
    input: z.object({
      bank_account_id: z.string().min(1),
      from: day.optional(),
      to: day.optional(),
      limit: limit.optional(),
    }),
    async run(ctx, args) {
      const lines = await ctx.ledger.listUncategorised(args.bank_account_id, {
        ...(args.from !== undefined ? { from: args.from } : {}),
        ...(args.to !== undefined ? { to: args.to } : {}),
      });
      return {
        transactions: lines.slice(0, args.limit ?? 50).map((line) => ({
          transaction_id: line.id,
          date: line.date,
          amount_cents: cents(line.amountMinor),
          description: line.description,
        })),
      };
    },
  }),
  defineTool({
    name: "report_profit_loss",
    description: "Profit and loss for a date range.",
    action: "read",
    input: z.object({
      from: day,
      to: day,
      compare: z.enum(["previous_period", "previous_year"]).optional(),
      basis: z.enum(["accrual", "cash"]).optional(),
    }),
    async run(ctx, args) {
      const range = { from: args.from, to: args.to };
      const current = await ctx.ledger.profitLoss(range);
      const comparison = await comparisonReport(args, (query) =>
        ctx.ledger.profitLoss(query),
      );
      return {
        ...reportBody(current),
        basis: args.basis ?? "accrual",
        ...(comparison === undefined ? {} : { comparison }),
      };
    },
  }),
  defineTool({
    name: "report_cash_flow",
    description: "Cash flow for a date range.",
    action: "read",
    input: z.object({ from: day, to: day }),
    async run(ctx, args) {
      return reportBody(
        await ctx.ledger.cashFlow({ from: args.from, to: args.to }),
      );
    },
  }),
  defineTool({
    name: "report_balance_sheet",
    description: "Balance sheet at a date.",
    action: "read",
    input: z.object({ as_of: day }),
    async run(ctx, args) {
      return reportBody(await ctx.ledger.balanceSheet(args.as_of));
    },
  }),
  defineTool({
    name: "report_aged_receivables",
    description: "Open invoices at a date.",
    action: "read",
    input: z.object({ as_of: day }),
    async run(ctx, args) {
      return reportBody(await ctx.ledger.receivableAging(args.as_of));
    },
  }),
  defineTool({
    name: "report_vat_summary",
    description:
      "Tax by country-pack code, with the ledger sales-tax report beside it.",
    action: "read",
    input: z.object({ from: day, to: day }),
    async run(ctx, args) {
      const report = await ctx.ledger.salesTaxLiability({
        from: args.from,
        to: args.to,
      });
      const body = reportBody(report);
      return {
        ...body,
        codes: ctx.pack.taxCodes().map((code) => {
          const amount = report.rows.find(
            (row) => row.label === code.code,
          )?.amountMinor;
          return {
            code: code.code,
            name: code.name,
            direction: code.direction,
            rate_bp: code.rateBp,
            return_field: code.returnField,
            amount_cents: amount === undefined ? 0 : cents(amount),
          };
        }),
      };
    },
  }),
  defineTool({
    name: "list_deadlines",
    description: "Due dates supplied by the country pack.",
    action: "read",
    input: z.object({
      from: day.optional(),
      to: day.optional(),
    }),
    async run(ctx, args) {
      const deadlines = ctx.pack.deadlines({
        ...(args.from !== undefined ? { from: args.from } : {}),
        ...(args.to !== undefined ? { to: args.to } : {}),
      });
      return {
        deadlines: deadlines.map((deadline) => ({
          kind: deadline.kind,
          due: deadline.due,
        })),
      };
    },
  }),
  defineTool({
    name: "list_proposals",
    description: "List proposals. This does not approve or commit them.",
    action: "read",
    input: z.object({
      status: proposalStatus.optional(),
      kind: z.string().min(1).optional(),
      channel: z.string().min(1).optional(),
    }),
    async run(ctx, args) {
      const rows = ctx.proposals.list({
        businessId: ctx.businessId,
        ...(args.status !== undefined ? { status: args.status } : {}),
        ...(args.kind !== undefined ? { kind: args.kind } : {}),
        ...(args.channel !== undefined ? { channel: args.channel } : {}),
      });
      return {
        proposals: rows.map((proposal) => ({
          proposal_id: proposal.id,
          kind: proposal.kind,
          status: proposal.status,
          channel: proposal.channel,
          total_cents: cents(proposal.totalMinor),
          preview_hash: proposal.previewHash,
        })),
      };
    },
  }),
  defineTool({
    name: "get_proposal",
    description: "Read one proposal, its preview, and its audit history.",
    action: "read",
    input: z.object({ proposal_id: z.string().min(1) }),
    async run(ctx, args) {
      const proposal = ctx.proposals.detail(args.proposal_id);
      const history = ctx.audit
        .read(ctx.businessId)
        .events.filter((event) => event.body.targetId === proposal.id)
        .map((event) => ({
          at: event.body.at,
          actor_id: event.body.actorId,
          kind: event.body.kind,
          hash: event.hash,
        }));
      return {
        proposal_id: proposal.id,
        kind: proposal.kind,
        status: proposal.status,
        channel: proposal.channel,
        preview_hash: proposal.previewHash,
        total_cents: cents(proposal.totalMinor),
        preview: proposal.preview,
        history,
      };
    },
  }),
  defineTool({
    name: "get_audit_log",
    description: "Read the audit chain.",
    action: "audit_log",
    input: z.object({
      from: day.optional(),
      to: day.optional(),
      actor: z.string().min(1).optional(),
      kind: z.string().min(1).optional(),
      limit: limit.optional(),
    }),
    async run(ctx, args) {
      const log = ctx.audit.read(ctx.businessId);
      const events = log.events.filter((event) => {
        const on = event.body.at.slice(0, 10);
        if (args.from !== undefined && on < args.from) {
          return false;
        }
        if (args.to !== undefined && on > args.to) {
          return false;
        }
        if (args.actor !== undefined && event.body.actorId !== args.actor) {
          return false;
        }
        if (args.kind !== undefined && event.body.kind !== args.kind) {
          return false;
        }
        return true;
      });
      return {
        chain_valid: log.chainValid,
        events: events.slice(0, args.limit ?? 50).map((event) => ({
          at: event.body.at,
          actor_id: event.body.actorId,
          actor_type: event.body.actorType,
          kind: event.body.kind,
          target_type: event.body.targetType,
          target_id: event.body.targetId,
          hash: event.hash,
        })),
      };
    },
  }),
];

export function toolAllowed(ctx: CallerContext, action: Action): boolean {
  return authorize(ctx.caller, action).ok;
}

export function defineTool<T>(definition: {
  name: string;
  description: string;
  action: Action;
  input: z.ZodType<T>;
  readOnly?: boolean;
  listed?: boolean;
  gate?: "before" | "handler";
  run: (ctx: CallerContext, args: T) => Promise<Record<string, unknown>>;
}): ToolDefinition {
  return {
    name: definition.name,
    description: definition.description,
    action: definition.action,
    input: definition.input,
    readOnly: definition.readOnly ?? true,
    listed: definition.listed ?? true,
    gate: definition.gate ?? "before",
    run: (ctx, args) => definition.run(ctx, definition.input.parse(args)),
  };
}

function reportBody(table: ReportTable): Record<string, unknown> {
  return {
    title: table.title,
    currency: table.currency,
    rows: table.rows.map((row) => ({
      label: row.label,
      amount_cents: cents(row.amountMinor),
    })),
  };
}

async function comparisonReport(
  args: {
    from: string;
    to: string;
    compare?: "previous_period" | "previous_year" | undefined;
  },
  load: (query: ReportQuery) => Promise<ReportTable>,
): Promise<Record<string, unknown> | undefined> {
  switch (args.compare) {
    case undefined:
      return undefined;
    case "previous_period":
      return compared(previousPeriod(args.from, args.to), load);
    case "previous_year":
      return compared(previousYear(args.from, args.to), load);
    default: {
      const unexpected: never = args.compare;
      throw new Error(String(unexpected));
    }
  }
}

async function compared(
  range: ReportQuery,
  load: (query: ReportQuery) => Promise<ReportTable>,
): Promise<Record<string, unknown>> {
  return { ...range, ...reportBody(await load(range)) };
}

function invoiceStatus(
  invoice: Invoice,
  today: string,
): "draft" | "unpaid" | "overdue" | "paid" {
  if (!invoice.sent) {
    return "draft";
  }
  if (invoice.totalMinor === 0n) {
    return "paid";
  }
  if (invoice.dueDate < today) {
    return "overdue";
  }
  return "unpaid";
}

export function matchScore(name: string, query: string): number {
  const left = name.trim().toLowerCase();
  const right = query.trim().toLowerCase();
  if (left === right) {
    return 1;
  }
  if (left.startsWith(right)) {
    return 0.9;
  }
  if (left.includes(right)) {
    return 0.6;
  }
  return 0.3;
}

export function businessDate(ctx: CallerContext): string {
  const now = ctx.now?.() ?? new Date();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ctx.profile.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function summarise(name: string, body: Record<string, unknown>): string {
  if (typeof body.summary === "string") {
    return body.summary;
  }
  switch (name) {
    case "get_business_profile":
      return `Business ${String(body.name)}`;
    case "find_customer":
    case "list_invoices":
    case "list_accounts":
    case "list_bank_accounts":
    case "list_proposals":
      return `${count(body)} rows`;
    default:
      return name;
  }
}

function count(body: Record<string, unknown>): number {
  for (const value of Object.values(body)) {
    if (Array.isArray(value)) {
      return value.length;
    }
  }
  return 0;
}

export type { ToolCallResult };
