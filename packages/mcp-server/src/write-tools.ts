import { randomUUID } from "node:crypto";

import {
  fingerprint,
  parseBankFile,
  type ColumnMap,
} from "@tallyhand/bank-import";
import {
  ProposalError,
  lineFromExclusive,
  vatFromExclusive,
  vatFromInclusive,
  type ProposalView,
  type TaxCodeDef,
} from "@tallyhand/core";
import { z } from "zod";

import type { CallerContext } from "./context.js";
import { addDays } from "./dates.js";
import { cents } from "./result.js";
import {
  businessDate,
  defineTool,
  matchScore,
  type ToolDefinition,
} from "./tools.js";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

type Warning = {
  code: string;
  message: string;
  severity: "info" | "warn" | "block";
};

type Built = {
  kind: string;
  input: Record<string, unknown>;
  ledgerPayload: Record<string, unknown>;
  preview: Record<string, unknown>;
  totalMinor: bigint;
  warnings: Warning[];
  summary: string;
};

type WritableKind =
  | "create_customer"
  | "create_invoice"
  | "send_invoice"
  | "record_payment"
  | "record_expense"
  | "bank_import"
  | "categorise_batch"
  | "reconcile"
  | "vat201_filed";

const customerInput = z.object({
  display_name: z.string().trim().min(1),
  company_name: z.string().trim().min(1).optional(),
  email: z.string().trim().min(1).optional(),
  vat_no: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(1).optional(),
  billing_address: z.string().trim().min(1).optional(),
});

const invoiceLine = z.object({
  description: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  unit_price_cents: z.number().int().nonnegative(),
  tax_code: z.string().trim().min(1),
  item_id: z.string().trim().min(1).optional(),
  account_id: z.string().trim().min(1).optional(),
});

const invoiceInput = z.object({
  customer_id: z.string().trim().min(1).optional(),
  proposal_ref: z.string().trim().min(1).optional(),
  lines: z.array(invoiceLine).min(1),
  invoice_date: day.optional(),
  due_date: day.optional(),
  due_in_days: z.number().int().nonnegative().optional(),
  prices_include_vat: z.boolean().optional(),
  reference: z.string().trim().min(1).optional(),
  notes: z.string().trim().min(1).optional(),
});

const sendInput = z.object({
  invoice_id: z.string().min(1),
  channel: z.enum(["email", "whatsapp"]),
  to: z.string().trim().min(1).optional(),
  message: z.string().trim().min(1).optional(),
});

const paymentInput = z.object({
  invoice_id: z.string().min(1),
  amount_cents: z.number().int().positive(),
  date: day,
  deposit_account_id: z.string().min(1),
  reference: z.string().trim().min(1).optional(),
});

const expenseLine = z.object({
  account_id: z.string().min(1),
  amount_cents: z.number().int().nonnegative(),
  tax_code: z.string().min(1),
  description: z.string().trim().min(1),
});

const expenseInput = z.object({
  date: day,
  payee: z.string().trim().min(1),
  lines: z.array(expenseLine).min(1),
  paid_from_account_id: z.string().min(1),
  document_id: z.string().min(1).optional(),
});

const slipInput = z.object({
  document_id: z.string().min(1),
  paid_from_account_id: z.string().min(1).optional(),
  not_business: z.boolean().optional(),
  overrides: z.object({
    date: day,
    supplier: z.string().trim().min(1),
    total_cents: z.number().int().nonnegative(),
    tax_code: z.string().min(1),
    vat_cents: z.number().int().nonnegative().optional(),
    account_id: z.string().min(1).optional(),
    description: z.string().trim().min(1).optional(),
  }),
});

const columnMapInput = z
  .object({
    date: z.string().trim().min(1),
    description: z.string().trim().min(1),
    amount: z.string().trim().min(1).optional(),
    debit: z.string().trim().min(1).optional(),
    credit: z.string().trim().min(1).optional(),
    balance: z.string().trim().min(1).optional(),
    delimiter: z.string().min(1).optional(),
    date_order: z.enum(["YMD", "DMY", "MDY"]).optional(),
    decimal_mark: z.enum([".", ","]).optional(),
    has_header: z.boolean().optional(),
    strip: z.array(z.string()).optional(),
  })
  .refine(
    (map) =>
      map.amount !== undefined ||
      (map.debit !== undefined && map.credit !== undefined),
    {
      message:
        "A column map needs an amount column or debit and credit columns",
    },
  );

const importInput = z.object({
  bank_account_id: z.string().min(1),
  upload_id: z.string().min(1),
  profile: z.string().trim().min(1).optional(),
  column_map: columnMapInput.optional(),
  content: z.string().min(1).max(1_000_000).optional(),
  lines: z
    .array(
      z.object({
        date: day,
        description: z.string(),
        amount_cents: z.number().int(),
      }),
    )
    .max(500)
    .optional(),
});

const suggestionInput = z.object({
  transaction_id: z.string().min(1),
  account_id: z.string().min(1),
  tax_code: z.string().min(1).optional(),
  confidence: z.number().min(0).max(1).optional(),
  match_type: z.string().min(1).optional(),
});

const categoriseInput = z.object({
  bank_account_id: z.string().min(1),
  transaction_ids: z.array(z.string().min(1)).optional(),
  strategy: z.enum(["rules_only", "rules_then_model"]).optional(),
  suggestions: z.array(suggestionInput).optional(),
});

const reconcileInput = z.object({
  bank_account_id: z.string().min(1),
  statement_end_date: day,
  statement_closing_balance_cents: z.number().int(),
});

const filedInput = z.object({
  draft_id: z.string().min(1),
  sars_reference: z.string().trim().min(1),
  filed_on: day,
  lock_period: z.boolean().optional(),
});

const noteInput = z.object({
  target: z.enum(["invoice", "expense", "bank_line", "draft"]),
  target_id: z.string().min(1),
  text: z.string().trim().min(1),
});

const updateInput = z.object({
  proposal_id: z.string().min(1),
  patch: z.record(z.string(), z.unknown()),
});

const approveInput = z.object({
  proposal_id: z.string().min(1),
  preview_hash: z.string().min(1),
});

const rejectInput = z.object({
  proposal_id: z.string().min(1),
  reason: z.string().trim().min(1).optional(),
});

export const writeTools: readonly ToolDefinition[] = [
  defineTool({
    name: "find_or_create_customer",
    description:
      "Return one confident customer match, or a proposal to create the customer.",
    action: "create_proposal",
    readOnly: false,
    input: z.object({
      name: z.string().trim().min(1),
      email: z.string().trim().min(1).optional(),
      vat_no: z.string().trim().min(1).optional(),
      phone: z.string().trim().min(1).optional(),
      billing_address: z.string().trim().min(1).optional(),
    }),
    async run(ctx, args) {
      const rows = await ctx.ledger.findCustomers(args.name, 5);
      const confident = rows
        .map((customer) => ({
          customer,
          score: matchScore(customer.name, args.name),
        }))
        .filter((row) => row.score >= 0.9);
      if (confident.length === 1) {
        const match = confident[0];
        if (match === undefined) {
          throw new Error("Expected one customer");
        }
        return { customer_id: match.customer.id, match_score: match.score };
      }
      return propose(
        ctx,
        buildCustomer({
          display_name: args.name,
          ...optional({
            email: args.email,
            vat_no: args.vat_no,
            phone: args.phone,
            billing_address: args.billing_address,
          }),
        }),
      );
    },
  }),
  defineTool({
    name: "create_customer",
    description: "Propose a new customer. Nothing is posted until approval.",
    action: "create_proposal",
    readOnly: false,
    input: customerInput,
    async run(ctx, args) {
      return propose(ctx, buildCustomer(args));
    },
  }),
  defineTool({
    name: "create_invoice",
    description: "Propose an invoice. Totals are computed here and not posted.",
    action: "create_proposal",
    readOnly: false,
    input: invoiceInput,
    async run(ctx, args) {
      return propose(ctx, await buildInvoice(ctx, args));
    },
  }),
  defineTool({
    name: "send_invoice",
    description: "Propose sending an invoice. The invoice is not sent yet.",
    action: "create_proposal",
    readOnly: false,
    input: sendInput,
    async run(ctx, args) {
      return propose(ctx, await buildSend(ctx, args));
    },
  }),
  defineTool({
    name: "record_payment",
    description: "Propose a payment. The ledger is unchanged until approval.",
    action: "create_proposal",
    readOnly: false,
    input: paymentInput,
    async run(ctx, args) {
      return propose(ctx, await buildPayment(ctx, args));
    },
  }),
  defineTool({
    name: "record_expense_from_slip",
    description:
      "Propose an expense from structured slip fields. No document is read here.",
    action: "create_proposal",
    readOnly: false,
    input: slipInput,
    async run(ctx, args) {
      return propose(ctx, await buildSlip(ctx, args));
    },
  }),
  defineTool({
    name: "record_expense",
    description: "Propose an expense. Nothing is posted until approval.",
    action: "create_proposal",
    readOnly: false,
    input: expenseInput,
    async run(ctx, args) {
      return propose(ctx, await buildExpense(ctx, args));
    },
  }),
  defineTool({
    name: "import_bank_csv",
    description:
      "Propose a bank import from CSV, OFX, or lines already supplied. Nothing is posted until approval.",
    action: "create_proposal",
    readOnly: false,
    input: importInput,
    async run(ctx, args) {
      return propose(ctx, await buildImport(ctx, args));
    },
  }),
  defineTool({
    name: "categorise_transactions",
    description: "Propose categories. Suggestions are stored; none are posted.",
    action: "create_proposal",
    readOnly: false,
    input: categoriseInput,
    async run(ctx, args) {
      return propose(ctx, await buildCategorise(ctx, args));
    },
  }),
  defineTool({
    name: "reconcile",
    description: "Propose a reconciliation. The period is not closed here.",
    action: "reconcile",
    readOnly: false,
    input: reconcileInput,
    async run(ctx, args) {
      return propose(ctx, await buildReconcile(ctx, args));
    },
  }),
  defineTool({
    name: "mark_vat201_filed",
    description:
      "Propose that a return was filed. The period is not locked here.",
    action: "vat_filed",
    readOnly: false,
    input: filedInput,
    async run(ctx, args) {
      return propose(ctx, buildFiled(args));
    },
  }),
  defineTool({
    name: "update_proposal",
    description:
      "Replace a pending proposal with a new version. The ledger is unchanged.",
    action: "create_proposal",
    readOnly: false,
    input: updateInput,
    async run(ctx, args) {
      const current = ctx.proposals.detail(args.proposal_id);
      assertCanRevise(ctx, current.createdByUserId);
      const built = await rebuild(ctx, current.kind, args.patch);
      const next = await ctx.proposals.update(current.id, ctx.caller, {
        input: built.input,
        ledgerPayload: built.ledgerPayload,
        preview: built.preview,
        totalMinor: built.totalMinor,
      });
      return proposalBody(next, built);
    },
  }),
  defineTool({
    name: "add_note",
    description: "Record a note on the audit log. The ledger is unchanged.",
    action: "notes",
    readOnly: false,
    input: noteInput,
    async run(ctx, args) {
      const noteId = randomUUID();
      const at = (ctx.now?.() ?? new Date()).toISOString();
      await ctx.audit.append(
        {
          businessId: ctx.businessId,
          actorType: "user",
          actorId: ctx.caller.userId,
          channel: ctx.caller.channel,
          kind: "note.added",
          targetType: args.target,
          targetId: args.target_id,
          data: { noteId, text: args.text },
        },
        at,
      );
      return {
        note_id: noteId,
        target: args.target,
        target_id: args.target_id,
        summary: "Note",
      };
    },
  }),
  defineTool({
    name: "approve_proposal",
    description: "Approve a proposal and post it. Not offered to models.",
    action: "approve_proposal",
    readOnly: false,
    listed: false,
    gate: "handler",
    input: approveInput,
    async run(ctx, args) {
      const result = await ctx.proposals.approve(
        args.proposal_id,
        args.preview_hash,
        ctx.caller,
      );
      switch (result.status) {
        case "committed":
          return {
            status: result.status,
            ledger_ref: result.ledgerRef,
            reference: result.reference,
            noop: result.noop,
            summary: "Approved",
          };
        case "failed":
          return {
            status: result.status,
            error: result.error,
            noop: result.noop,
            summary: result.error,
          };
        default: {
          const unexpected: never = result;
          throw new Error(String(unexpected));
        }
      }
    },
  }),
  defineTool({
    name: "reject_proposal",
    description: "Reject a proposal. Not offered to models.",
    action: "approve_proposal",
    readOnly: false,
    listed: false,
    gate: "handler",
    input: rejectInput,
    async run(ctx, args) {
      const view =
        args.reason === undefined
          ? await ctx.proposals.reject(args.proposal_id, ctx.caller)
          : await ctx.proposals.reject(
              args.proposal_id,
              ctx.caller,
              args.reason,
            );
      return {
        ok: true,
        proposal_id: view.id,
        status: view.status,
        summary: "Rejected",
      };
    },
  }),
];

function buildCustomer(args: z.infer<typeof customerInput>): Built {
  const details = optional({
    company_name: args.company_name,
    email: args.email,
    vat_no: args.vat_no,
    phone: args.phone,
    billing_address: args.billing_address,
  });
  const preview = { display_name: args.display_name, ...details };
  return {
    kind: "create_customer",
    input: preview,
    ledgerPayload: {
      name: args.display_name,
      ...optional({ email: args.email }),
    },
    preview,
    totalMinor: 0n,
    warnings: [],
    summary: `Customer ${args.display_name}`,
  };
}

async function buildInvoice(
  ctx: CallerContext,
  args: z.infer<typeof invoiceInput>,
): Promise<Built> {
  const hasCustomer = args.customer_id !== undefined;
  const hasProposal = args.proposal_ref !== undefined;
  if (hasCustomer === hasProposal) {
    throw new Error("Pass customer_id or proposal_ref");
  }
  if (args.due_date !== undefined && args.due_in_days !== undefined) {
    throw new Error("Pass due_date or due_in_days, not both");
  }
  const inclusive = args.prices_include_vat ?? false;
  const invoiceDate = args.invoice_date ?? businessDate(ctx);
  const dueDate =
    args.due_date ??
    (args.due_in_days === undefined
      ? invoiceDate
      : addDays(invoiceDate, args.due_in_days));
  const baseCurrency = await currencyOf(ctx);
  let net = 0n;
  let tax = 0n;
  const taxByCode = new Map<string, bigint>();
  const lines = [];
  for (const line of args.lines) {
    const code = requireCode(ctx, line.tax_code);
    const priced = priceLine({
      quantity: line.quantity,
      unitCents: line.unit_price_cents,
      rateBp: code.rateBp,
      inclusive,
    });
    net += priced.net;
    tax += priced.tax;
    taxByCode.set(code.code, (taxByCode.get(code.code) ?? 0n) + priced.tax);
    lines.push({
      description: line.description,
      quantity: line.quantity,
      unit_price_cents: line.unit_price_cents,
      tax_code: line.tax_code,
      net_cents: cents(priced.net),
      tax_cents: cents(priced.tax),
      total_cents: cents(priced.total),
      ...optional({ item_id: line.item_id, account_id: line.account_id }),
    });
  }
  const total = net + tax;
  const warnings: Warning[] = [];
  if (args.customer_id !== undefined) {
    const duplicates = await duplicateInvoice(ctx, args.customer_id, total);
    warnings.push(...duplicates);
  }
  for (const rule of ctx.pack.invoiceRules()) {
    warnings.push({
      code: rule.id,
      message: rule.description,
      severity: "info",
    });
  }
  const preview = {
    currency: baseCurrency,
    invoice_date: invoiceDate,
    due_date: dueDate,
    prices_include_vat: inclusive,
    net_cents: cents(net),
    tax_cents: cents(tax),
    total_cents: cents(total),
    tax_by_code: [...taxByCode.entries()].map(([code, amount]) => ({
      code,
      amount_cents: cents(amount),
    })),
    lines,
    ...optional({
      customer_id: args.customer_id,
      proposal_ref: args.proposal_ref,
      reference: args.reference,
      notes: args.notes,
    }),
  };
  return {
    kind: "create_invoice",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: total,
    warnings,
    summary: `Invoice ${ctx.pack.format.money(total)}`,
  };
}

async function buildSend(
  ctx: CallerContext,
  args: z.infer<typeof sendInput>,
): Promise<Built> {
  const invoice = await ctx.ledger.getInvoice(args.invoice_id);
  const preview = {
    invoice_id: invoice.id,
    channel: args.channel,
    total_cents: cents(invoice.totalMinor),
    ...optional({ to: args.to, message: args.message }),
  };
  return {
    kind: "send_invoice",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: invoice.totalMinor,
    warnings: [],
    summary: `Send invoice ${ctx.pack.format.money(invoice.totalMinor)}`,
  };
}

async function buildPayment(
  ctx: CallerContext,
  args: z.infer<typeof paymentInput>,
): Promise<Built> {
  const invoice = await ctx.ledger.getInvoice(args.invoice_id);
  const amount = minorUnits(args.amount_cents);
  const preview = {
    invoice_id: invoice.id,
    customer_id: invoice.customerId,
    amount_cents: cents(amount),
    date: args.date,
    deposit_account_id: args.deposit_account_id,
    currency: invoice.currency,
    ...optional({ reference: args.reference }),
  };
  return {
    kind: "record_payment",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: amount,
    warnings: [],
    summary: `Payment ${ctx.pack.format.money(amount)}`,
  };
}

async function buildExpense(
  ctx: CallerContext,
  args: z.infer<typeof expenseInput>,
  extra?: { notBusiness?: boolean },
): Promise<Built> {
  let net = 0n;
  let tax = 0n;
  const lines = [];
  for (const line of args.lines) {
    const code = requireCode(ctx, line.tax_code);
    const lineNet = minorUnits(line.amount_cents);
    const lineTax = vatFromExclusive(lineNet, code.rateBp);
    net += lineNet;
    tax += lineTax;
    lines.push({
      account_id: line.account_id,
      description: line.description,
      tax_code: line.tax_code,
      amount_cents: line.amount_cents,
      net_cents: cents(lineNet),
      tax_cents: cents(lineTax),
      total_cents: cents(lineNet + lineTax),
    });
  }
  const total = net + tax;
  const preview = {
    date: args.date,
    payee: args.payee,
    paid_from_account_id: args.paid_from_account_id,
    net_cents: cents(net),
    tax_cents: cents(tax),
    total_cents: cents(total),
    lines,
    not_business: extra?.notBusiness ?? false,
    ...optional({ document_id: args.document_id }),
  };
  return {
    kind: "record_expense",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: total,
    warnings: [],
    summary: `Expense ${ctx.pack.format.money(total)}`,
  };
}

async function buildSlip(
  ctx: CallerContext,
  args: z.infer<typeof slipInput>,
): Promise<Built> {
  const code = requireCode(ctx, args.overrides.tax_code);
  const stated = minorUnits(args.overrides.total_cents);
  const tax =
    args.overrides.vat_cents === undefined
      ? vatFromExclusive(stated, code.rateBp)
      : minorUnits(args.overrides.vat_cents);
  const net = args.overrides.vat_cents === undefined ? stated : stated - tax;
  if (net < 0n) {
    throw new Error("vat_cents is greater than total_cents");
  }
  const accountId =
    args.overrides.account_id ?? args.paid_from_account_id ?? "";
  if (accountId.length === 0) {
    throw new Error("account_id or paid_from_account_id is required");
  }
  const paidFrom = args.paid_from_account_id ?? accountId;
  const total = net + tax;
  const preview = {
    date: args.overrides.date,
    payee: args.overrides.supplier,
    paid_from_account_id: paidFrom,
    document_id: args.document_id,
    net_cents: cents(net),
    tax_cents: cents(tax),
    total_cents: cents(total),
    not_business: args.not_business ?? false,
    lines: [
      {
        account_id: accountId,
        description: args.overrides.description ?? args.overrides.supplier,
        tax_code: code.code,
        amount_cents: cents(net),
        net_cents: cents(net),
        tax_cents: cents(tax),
        total_cents: cents(total),
      },
    ],
  };
  return {
    kind: "record_expense",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: total,
    warnings: [],
    summary: `Expense ${ctx.pack.format.money(total)}`,
  };
}

async function buildImport(
  ctx: CallerContext,
  args: z.infer<typeof importInput>,
): Promise<Built> {
  const seen = await fingerprintsOnAccount(ctx, args.bank_account_id);
  if (args.content !== undefined) {
    const parsed = parseBankFile({
      content: args.content,
      accountKey: args.bank_account_id,
      profiles: ctx.bankProfiles ?? [],
      seenFingerprints: seen,
      ...(args.profile !== undefined ? { profileId: args.profile } : {}),
      ...(args.column_map !== undefined
        ? { columnMap: toColumnMap(args.column_map) }
        : {}),
    });
    const warnings: Warning[] = [];
    if (parsed.balanceCheck === "mismatch") {
      warnings.push({
        code: "VALIDATION",
        message: "The running balance does not match the line amounts.",
        severity: "warn",
      });
    }
    if (parsed.lines.length === 0) {
      warnings.push({
        code: "CONFIG_MISSING",
        message: "No statement lines were supplied.",
        severity: "info",
      });
    }
    let total = 0n;
    for (const line of parsed.fresh) total += magnitude(line.amountMinor);
    const preview = {
      bank_account_id: args.bank_account_id,
      upload_id: args.upload_id,
      profile: parsed.profileId,
      parsed_count: parsed.lines.length,
      duplicate_count: parsed.duplicates.length,
      new_count: parsed.fresh.length,
      balance_check: parsed.balanceCheck,
      opening_cents:
        parsed.openingMinor === null ? null : cents(parsed.openingMinor),
      closing_cents:
        parsed.closingMinor === null ? null : cents(parsed.closingMinor),
      normalised_csv: parsed.normalisedCsv,
      lines: parsed.lines.map((line) => ({
        date: line.date,
        description: line.description,
        amount_cents: cents(line.amountMinor),
        duplicate: line.duplicate,
        fingerprint: line.fingerprint,
        ...optional({
          balance_cents:
            line.balanceMinor === undefined
              ? undefined
              : cents(line.balanceMinor),
        }),
      })),
    };
    return {
      kind: "bank_import",
      input: preview,
      ledgerPayload: preview,
      preview,
      totalMinor: total,
      warnings,
      summary: `Bank import ${String(parsed.fresh.length)} new lines`,
    };
  }
  const supplied = (args.lines ?? []).map((line) => ({
    date: line.date,
    description: line.description,
    amountMinor: minorUnits(line.amount_cents),
  }));
  const classified = classifySupplied(supplied, args.bank_account_id, seen);
  const fresh = classified.filter((line) => !line.duplicate);
  let total = 0n;
  for (const line of fresh) total += magnitude(line.amountMinor);
  const warnings: Warning[] = [];
  if (classified.length === 0) {
    warnings.push({
      code: "CONFIG_MISSING",
      message: "No statement lines were supplied.",
      severity: "info",
    });
  }
  const preview = {
    bank_account_id: args.bank_account_id,
    upload_id: args.upload_id,
    parsed_count: classified.length,
    duplicate_count: classified.length - fresh.length,
    new_count: fresh.length,
    balance_check: "unavailable",
    opening_cents: null,
    closing_cents: null,
    normalised_csv: statementCsv(fresh),
    lines: classified.map((line) => ({
      date: line.date,
      description: line.description,
      amount_cents: cents(line.amountMinor),
      duplicate: line.duplicate,
      fingerprint: line.fingerprint,
    })),
    ...optional({ profile: args.profile, column_map: args.column_map }),
  };
  return {
    kind: "bank_import",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: total,
    warnings,
    summary: `Bank import ${String(fresh.length)} new lines`,
  };
}

async function buildCategorise(
  ctx: CallerContext,
  args: z.infer<typeof categoriseInput>,
): Promise<Built> {
  const open = await ctx.ledger.listUncategorised(args.bank_account_id);
  const wanted =
    args.transaction_ids === undefined
      ? open
      : open.filter((line) => args.transaction_ids?.includes(line.id));
  const suggestions =
    args.suggestions ??
    wanted.map((line) => ({
      transaction_id: line.id,
      account_id: args.bank_account_id,
      match_type: "unreviewed",
    }));
  let total = 0n;
  for (const line of wanted) {
    const amount = line.amountMinor;
    total += amount < 0n ? -amount : amount;
  }
  const warnings: Warning[] = [];
  if (args.strategy === "rules_then_model" || args.suggestions === undefined) {
    warnings.push({
      code: "CONFIG_MISSING",
      message: "Category suggestions are not generated here.",
      severity: "info",
    });
  }
  const preview = {
    bank_account_id: args.bank_account_id,
    strategy: args.strategy ?? "rules_only",
    suggestions: suggestions.map((line) =>
      optional({
        transaction_id: line.transaction_id,
        account_id: line.account_id,
        tax_code: "tax_code" in line ? line.tax_code : undefined,
        confidence: "confidence" in line ? line.confidence : undefined,
        match_type: line.match_type,
      }),
    ),
  };
  return {
    kind: "categorise_batch",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: total,
    warnings,
    summary: `Categorise ${String(suggestions.length)} lines`,
  };
}

async function buildReconcile(
  ctx: CallerContext,
  args: z.infer<typeof reconcileInput>,
): Promise<Built> {
  const open = await ctx.ledger.listUncategorised(args.bank_account_id);
  let openTotal = 0n;
  for (const line of open) {
    openTotal += line.amountMinor;
  }
  const closing = minorUnits(args.statement_closing_balance_cents);
  const difference = closing - openTotal;
  const preview = {
    bank_account_id: args.bank_account_id,
    statement_end_date: args.statement_end_date,
    statement_closing_balance_cents: cents(closing),
    open_lines_cents: cents(openTotal),
    difference_cents: cents(difference),
    difference_basis: "closing_minus_open_lines",
  };
  const absolute = difference < 0n ? -difference : difference;
  return {
    kind: "reconcile",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: absolute,
    warnings: [],
    summary: `Reconcile ${ctx.pack.format.money(absolute)}`,
  };
}

function buildFiled(args: z.infer<typeof filedInput>): Built {
  const preview = {
    draft_id: args.draft_id,
    sars_reference: args.sars_reference,
    filed_on: args.filed_on,
    lock_period: args.lock_period ?? true,
  };
  return {
    kind: "vat201_filed",
    input: preview,
    ledgerPayload: preview,
    preview,
    totalMinor: 0n,
    warnings: [],
    summary: "Return filed",
  };
}

async function rebuild(
  ctx: CallerContext,
  kind: string,
  patch: Record<string, unknown>,
): Promise<Built> {
  const writable = writableKind(kind);
  switch (writable) {
    case "create_customer":
      return buildCustomer(parseInput(customerInput, patch));
    case "create_invoice":
      return buildInvoice(ctx, parseInput(invoiceInput, patch));
    case "send_invoice":
      return buildSend(ctx, parseInput(sendInput, patch));
    case "record_payment":
      return buildPayment(ctx, parseInput(paymentInput, patch));
    case "record_expense":
      return buildExpense(ctx, parseInput(expenseInput, patch));
    case "bank_import":
      return buildImport(ctx, parseInput(importInput, patch));
    case "categorise_batch":
      return buildCategorise(ctx, parseInput(categoriseInput, patch));
    case "reconcile":
      return buildReconcile(ctx, parseInput(reconcileInput, patch));
    case "vat201_filed":
      return buildFiled(parseInput(filedInput, patch));
    default: {
      const unexpected: never = writable;
      throw new Error(String(unexpected));
    }
  }
}

function writableKind(kind: string): WritableKind {
  switch (kind) {
    case "create_customer":
    case "create_invoice":
    case "send_invoice":
    case "record_payment":
    case "record_expense":
    case "bank_import":
    case "categorise_batch":
    case "reconcile":
    case "vat201_filed":
      return kind;
    default:
      throw new Error(`Cannot update ${kind}`);
  }
}

async function propose(
  ctx: CallerContext,
  built: Built,
): Promise<Record<string, unknown>> {
  const view = await ctx.proposals.create({
    businessId: ctx.businessId,
    caller: ctx.caller,
    kind: built.kind,
    input: built.input,
    ledgerPayload: built.ledgerPayload,
    preview: built.preview,
    totalMinor: built.totalMinor,
  });
  return proposalBody(view, built);
}

function proposalBody(
  view: ProposalView,
  built: Built,
): Record<string, unknown> {
  return {
    proposal_id: view.id,
    kind: view.kind,
    status: view.status,
    summary: built.summary,
    preview: built.preview,
    warnings: built.warnings,
    preview_hash: view.previewHash,
    expires_at: view.expiresAt,
    approve_url: `/proposals/${view.id}`,
    total_cents: cents(view.totalMinor),
  };
}

function assertCanRevise(ctx: CallerContext, createdByUserId: string): void {
  switch (ctx.caller.role) {
    case "owner":
      return;
    case "staff":
      if (createdByUserId !== ctx.caller.userId) {
        throw new ProposalError(
          "FORBIDDEN",
          403,
          "Not allowed to update this proposal",
        );
      }
      return;
    case "accountant":
      throw new ProposalError(
        "FORBIDDEN",
        403,
        "Not allowed to update this proposal",
      );
    default: {
      const unexpected: never = ctx.caller.role;
      throw new Error(String(unexpected));
    }
  }
}

async function duplicateInvoice(
  ctx: CallerContext,
  customerId: string,
  total: bigint,
): Promise<Warning[]> {
  const summaries = await ctx.ledger.listInvoices({ customerId });
  for (const summary of summaries) {
    const existing = await ctx.ledger.getInvoice(summary.id);
    if (existing.totalMinor === total) {
      return [
        {
          code: "DUPLICATE_SUSPECTED",
          message: "An invoice for this customer has the same total",
          severity: "block",
        },
      ];
    }
  }
  return [];
}

function priceLine(input: {
  quantity: number;
  unitCents: number;
  rateBp: number;
  inclusive: boolean;
}): { net: bigint; tax: bigint; total: bigint } {
  if (input.inclusive) {
    const gross = BigInt(input.quantity) * minorUnits(input.unitCents);
    const tax = vatFromInclusive(gross, input.rateBp);
    return { net: gross - tax, tax, total: gross };
  }
  const priced = lineFromExclusive({
    quantity: BigInt(input.quantity),
    unitMinor: minorUnits(input.unitCents),
    rateBp: input.rateBp,
  });
  return {
    net: priced.netMinor,
    tax: priced.vatMinor,
    total: priced.totalMinor,
  };
}

function requireCode(ctx: CallerContext, code: string): TaxCodeDef {
  const found = ctx.pack.taxCodes().find((item) => item.code === code);
  if (found === undefined) {
    throw new Error(`Unknown tax code ${code}`);
  }
  return found;
}

async function currencyOf(ctx: CallerContext): Promise<string> {
  const health = await ctx.ledger.health();
  if (health.baseCurrency === undefined) {
    throw new Error("Ledger has no base currency");
  }
  return health.baseCurrency;
}

function minorUnits(value: number): bigint {
  if (!Number.isSafeInteger(value)) {
    throw new Error("Amount must be an integer number of minor units");
  }
  return BigInt(value);
}

function magnitude(amount: bigint): bigint {
  return amount < 0n ? -amount : amount;
}

async function fingerprintsOnAccount(
  ctx: CallerContext,
  accountId: string,
): Promise<string[]> {
  const lines = await ctx.ledger.listUncategorised(accountId);
  return lines.map((line) =>
    fingerprint({
      accountKey: accountId,
      date: line.date,
      amountMinor: line.amountMinor,
      description: line.description,
    }),
  );
}

function classifySupplied(
  lines: { date: string; description: string; amountMinor: bigint }[],
  accountKey: string,
  seenFingerprints: readonly string[],
): {
  date: string;
  description: string;
  amountMinor: bigint;
  fingerprint: string;
  duplicate: boolean;
}[] {
  const seen = new Set(seenFingerprints);
  const accepted = new Set<string>();
  return lines.map((line) => {
    const id = fingerprint({
      accountKey,
      date: line.date,
      amountMinor: line.amountMinor,
      description: line.description,
    });
    const duplicate = seen.has(id) || accepted.has(id);
    if (!duplicate) accepted.add(id);
    return { ...line, fingerprint: id, duplicate };
  });
}

function statementCsv(
  lines: readonly { date: string; description: string; amountMinor: bigint }[],
): string {
  const rows = ["date,description,amount_minor"];
  for (const line of lines) {
    rows.push(
      [line.date, csvField(line.description), line.amountMinor.toString()].join(
        ",",
      ),
    );
  }
  return rows.join("\n");
}

function csvField(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function toColumnMap(map: z.infer<typeof columnMapInput>): ColumnMap {
  return {
    date: map.date,
    description: map.description,
    ...(map.amount !== undefined ? { amount: map.amount } : {}),
    ...(map.debit !== undefined ? { debit: map.debit } : {}),
    ...(map.credit !== undefined ? { credit: map.credit } : {}),
    ...(map.balance !== undefined ? { balance: map.balance } : {}),
    ...(map.delimiter !== undefined ? { delimiter: map.delimiter } : {}),
    ...(map.date_order !== undefined ? { dateOrder: map.date_order } : {}),
    ...(map.decimal_mark !== undefined
      ? { decimalMark: map.decimal_mark }
      : {}),
    ...(map.has_header !== undefined ? { hasHeader: map.has_header } : {}),
    ...(map.strip !== undefined ? { strip: map.strip } : {}),
  };
}

function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  return parsed.data;
}

function optional(entries: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}
