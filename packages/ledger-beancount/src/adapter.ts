import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { vatFromExclusive, vatFromInclusive } from "@tallyhand/core";
import {
  LedgerError,
  type Account,
  type AccountSpec,
  type AccountType,
  type BankLine,
  type Categorisation,
  type Customer,
  type DateRange,
  type Expense,
  type ExpenseEntry,
  type FileRef,
  type Invoice,
  type InvoiceEntry,
  type InvoiceQuery,
  type InvoiceSummary,
  type LedgerAdapter,
  type LedgerKind,
  type LedgerRef,
  type NewCustomer,
  type NewExpense,
  type NewInvoice,
  type NewPayment,
  type Payment,
  type Reconciliation,
  type ReconcileInput,
  type ReportQuery,
  type ReportTable,
  type SendSpec,
  type TaxDirection,
  type TaxRate,
  type TaxRateSpec,
} from "@tallyhand/ledger";

import {
  parseJournal,
  renderJournal,
  type CustomerRecord,
  type ExpenseLineRecord,
  type ExpenseRecord,
  type InvoiceLineRecord,
  type InvoiceRecord,
  type Journal,
  type PaymentRecord,
} from "./journal.js";

const FILE_NAME = "books.beancount";
const CURRENCY = /^[A-Z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type BeancountLedgerOptions = {
  directory: string;
  orgName: string;
  baseCurrency: string;
};

/**
 * File ledger. It writes one plain text book and answers reports from that
 * file. It does not run an external ledger program.
 */
export function createBeancountLedger(
  options: BeancountLedgerOptions,
): LedgerAdapter {
  return new BeancountLedger(options);
}

class BeancountLedger implements LedgerAdapter {
  readonly kind = "beancount" as const;
  private readonly directory: string;
  private readonly orgName: string;
  private readonly baseCurrency: string;

  constructor(options: BeancountLedgerOptions) {
    const orgName = options.orgName.trim();
    if (orgName.length === 0) {
      throw new LedgerError("INVALID", "orgName is required");
    }
    const baseCurrency = options.baseCurrency.trim().toUpperCase();
    if (!CURRENCY.test(baseCurrency)) {
      throw new LedgerError("INVALID", "baseCurrency must be three letters");
    }
    this.directory = options.directory;
    this.orgName = orgName;
    this.baseCurrency = baseCurrency;
  }

  async health(): Promise<{
    ok: boolean;
    version: string;
    orgName: string;
    baseCurrency: string;
  }> {
    const journal = await this.load();
    return {
      ok: true,
      version: "beancount-file",
      orgName: journal.title,
      baseCurrency: journal.currency,
    };
  }

  async listAccounts(q?: { type?: AccountType }): Promise<Account[]> {
    if (q?.type !== undefined) {
      assertAccountType(q.type);
    }
    const journal = await this.load();
    return journal.accounts
      .filter((account) => q?.type === undefined || account.type === q.type)
      .sort((left, right) => compareText(left.code, right.code))
      .map(toAccount);
  }

  async ensureAccount(spec: AccountSpec): Promise<Account> {
    assertAccountType(spec.type);
    const journal = await this.load();
    this.assertCurrency(spec.currency);
    const code = requiredText(spec.code, "code");
    const existing = journal.accounts.find((account) => account.code === code);
    if (existing !== undefined) {
      return toAccount(existing);
    }
    const account = {
      id: randomUUID(),
      code,
      name: requiredText(spec.name, "name"),
      type: spec.type,
      currency: this.baseCurrency,
      ...(spec.detailType !== undefined ? { detailType: spec.detailType } : {}),
    };
    journal.accounts.push(account);
    await this.save(journal);
    return toAccount(account);
  }

  async listTaxRates(): Promise<TaxRate[]> {
    const journal = await this.load();
    return journal.taxes
      .slice()
      .sort((left, right) => compareText(left.code, right.code))
      .map(toTax);
  }

  async ensureTaxRate(spec: TaxRateSpec): Promise<TaxRate> {
    assertDirection(spec.direction);
    assertRateBp(spec.rateBp);
    const journal = await this.load();
    const code = requiredText(spec.code, "code");
    const existing = journal.taxes.find((tax) => tax.code === code);
    if (existing !== undefined) {
      if (
        existing.rateBp !== spec.rateBp ||
        existing.direction !== spec.direction
      ) {
        throw new LedgerError(
          "CONFLICT",
          "Tax code already has a different rate",
        );
      }
      return toTax(existing);
    }
    const tax = {
      id: randomUUID(),
      code,
      name: requiredText(spec.name, "name"),
      rateBp: spec.rateBp,
      direction: spec.direction,
    };
    journal.taxes.push(tax);
    await this.save(journal);
    return toTax(tax);
  }

  async findCustomers(query: string, limit: number): Promise<Customer[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new LedgerError("INVALID", "limit must be a positive integer");
    }
    const needle = query.trim().toLowerCase();
    const journal = await this.load();
    return journal.customers
      .filter(
        (customer) =>
          needle.length === 0 || customer.name.toLowerCase().includes(needle),
      )
      .sort((left, right) => compareText(left.name, right.name))
      .slice(0, limit)
      .map(toCustomer);
  }

  async createCustomer(input: NewCustomer, ref: string): Promise<Customer> {
    const reference = requiredText(ref, "reference");
    const journal = await this.load();
    const existing = journal.customers.find(
      (customer) => customer.reference === reference,
    );
    if (existing !== undefined) {
      return toCustomer(existing);
    }
    const email = input.email?.trim() ?? "";
    const customer: CustomerRecord = {
      id: randomUUID(),
      reference,
      name: requiredText(input.name, "name"),
      email: email.length > 0 ? email : null,
    };
    journal.customers.push(customer);
    await this.save(journal);
    return toCustomer(customer);
  }

  async createInvoice(input: NewInvoice, ref: string): Promise<Invoice> {
    const reference = requiredText(ref, "reference");
    const journal = await this.load();
    const existing = journal.invoices.find(
      (invoice) => invoice.reference === reference,
    );
    if (existing !== undefined) {
      return toInvoice(existing);
    }
    assertDate(input.invoiceDate, "invoiceDate");
    assertDate(input.dueDate, "dueDate");
    if (input.dueDate < input.invoiceDate) {
      throw new LedgerError("INVALID", "dueDate is before invoiceDate");
    }
    this.assertCurrency(input.currency);
    const customer = journal.customers.find(
      (item) => item.id === input.customerId,
    );
    if (customer === undefined) {
      throw new LedgerError("NOT_FOUND", "Customer not found");
    }
    if (input.entries.length === 0) {
      throw new LedgerError("INVALID", "Invoice needs a line");
    }
    const lines = input.entries.map((entry) =>
      postSaleLine(journal, entry, input.inclusive),
    );
    const invoice: InvoiceRecord = {
      id: randomUUID(),
      reference,
      customerId: customer.id,
      payee: customer.name,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      currency: this.baseCurrency,
      inclusive: input.inclusive,
      sent: false,
      netMinor: sum(lines, (line) => line.netMinor),
      taxMinor: sum(lines, (line) => line.taxMinor),
      totalMinor: sum(lines, (line) => line.totalMinor),
      lines,
    };
    journal.invoices.push(invoice);
    await this.save(journal);
    return toInvoice(invoice);
  }

  async getInvoice(id: string): Promise<Invoice> {
    const journal = await this.load();
    const invoice = journal.invoices.find((item) => item.id === id);
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    return toInvoice(invoice);
  }

  async listInvoices(q: InvoiceQuery): Promise<InvoiceSummary[]> {
    if (q.from !== undefined) {
      assertDate(q.from, "from");
    }
    if (q.to !== undefined) {
      assertDate(q.to, "to");
    }
    const journal = await this.load();
    return journal.invoices
      .filter((invoice) => {
        if (q.customerId !== undefined && invoice.customerId !== q.customerId) {
          return false;
        }
        if (q.from !== undefined && invoice.invoiceDate < q.from) {
          return false;
        }
        if (q.to !== undefined && invoice.invoiceDate > q.to) {
          return false;
        }
        return true;
      })
      .sort((left, right) => compareText(left.invoiceDate, right.invoiceDate))
      .map((invoice) => ({
        id: invoice.id,
        reference: invoice.reference,
        customerId: invoice.customerId,
        invoiceDate: invoice.invoiceDate,
        currency: invoice.currency,
        totalMinor: invoice.totalMinor,
      }));
  }

  async sendInvoice(id: string, how: SendSpec): Promise<void> {
    assertSend(how.how);
    const journal = await this.load();
    const invoice = journal.invoices.find((item) => item.id === id);
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    invoice.sent = true;
    await this.save(journal);
  }

  async recordPayment(input: NewPayment, ref: string): Promise<Payment> {
    const reference = requiredText(ref, "reference");
    const journal = await this.load();
    const existing = journal.payments.find(
      (payment) => payment.reference === reference,
    );
    if (existing !== undefined) {
      return toPayment(existing);
    }
    assertDate(input.date, "date");
    this.assertCurrency(input.currency);
    assertPositive(input.amountMinor, "amountMinor");
    const invoice = journal.invoices.find(
      (item) => item.id === input.invoiceId,
    );
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    if (invoice.customerId !== input.customerId) {
      throw new LedgerError(
        "INVALID",
        "Payment customer does not match the invoice",
      );
    }
    if (input.amountMinor > outstanding(journal, invoice.id)) {
      throw new LedgerError(
        "INVALID",
        "Payment is more than the amount outstanding",
      );
    }
    const customer = journal.customers.find(
      (item) => item.id === input.customerId,
    );
    const payment: PaymentRecord = {
      id: randomUUID(),
      reference,
      customerId: input.customerId,
      invoiceId: invoice.id,
      payee: customer?.name ?? invoice.payee,
      date: input.date,
      amountMinor: input.amountMinor,
      currency: this.baseCurrency,
    };
    journal.payments.push(payment);
    await this.save(journal);
    return toPayment(payment);
  }

  async createExpense(input: NewExpense, ref: string): Promise<Expense> {
    const reference = requiredText(ref, "reference");
    const journal = await this.load();
    const existing = journal.expenses.find(
      (expense) => expense.reference === reference,
    );
    if (existing !== undefined) {
      return toExpense(existing);
    }
    assertDate(input.date, "date");
    this.assertCurrency(input.currency);
    if (input.entries.length === 0) {
      throw new LedgerError("INVALID", "Expense needs a line");
    }
    const lines = input.entries.map((entry) =>
      postExpenseLine(journal, entry, input.inclusive),
    );
    const expense: ExpenseRecord = {
      id: randomUUID(),
      reference,
      payee: requiredText(input.payee, "payee"),
      date: input.date,
      currency: this.baseCurrency,
      inclusive: input.inclusive,
      netMinor: sum(lines, (line) => line.netMinor),
      taxMinor: sum(lines, (line) => line.taxMinor),
      totalMinor: sum(lines, (line) => line.totalMinor),
      lines,
    };
    journal.expenses.push(expense);
    await this.save(journal);
    return toExpense(expense);
  }

  async attachDocument(target: LedgerRef, file: FileRef): Promise<void> {
    unsupported("attachDocument", target, file);
  }

  async importBankLines(
    bankAccountId: string,
    csv: Buffer,
  ): Promise<{ imported: number }> {
    unsupported("importBankLines", bankAccountId, csv);
  }

  async listUncategorised(
    bankAccountId: string,
    q?: DateRange,
  ): Promise<BankLine[]> {
    unsupported("listUncategorised", bankAccountId, q);
  }

  async categorise(lines: Categorisation[]): Promise<void> {
    unsupported("categorise", lines);
  }

  async match(lineId: string, target: LedgerRef): Promise<void> {
    unsupported("match", lineId, target);
  }

  async createReconciliation(input: ReconcileInput): Promise<Reconciliation> {
    unsupported("createReconciliation", input);
  }

  async profitLoss(q: ReportQuery): Promise<ReportTable> {
    assertRange(q);
    const journal = await this.load();
    let income = 0n;
    let expense = 0n;
    for (const invoice of journal.invoices) {
      if (within(invoice.invoiceDate, q)) {
        income += invoice.netMinor;
      }
    }
    for (const item of journal.expenses) {
      if (within(item.date, q)) {
        expense += item.netMinor;
      }
    }
    return table(journal, "Profit and loss", [
      { label: "income", amountMinor: income },
      { label: "expense", amountMinor: expense },
      { label: "net", amountMinor: income - expense },
    ]);
  }

  async cashFlow(q: ReportQuery): Promise<ReportTable> {
    assertRange(q);
    const journal = await this.load();
    let received = 0n;
    let spent = 0n;
    for (const payment of journal.payments) {
      if (within(payment.date, q)) {
        received += payment.amountMinor;
      }
    }
    for (const item of journal.expenses) {
      if (within(item.date, q)) {
        spent += item.totalMinor;
      }
    }
    return table(journal, "Cash flow", [
      { label: "in", amountMinor: received },
      { label: "out", amountMinor: spent },
      { label: "net", amountMinor: received - spent },
    ]);
  }

  async balanceSheet(asOf: string): Promise<ReportTable> {
    assertDate(asOf, "asOf");
    const journal = await this.load();
    let receivable = 0n;
    for (const invoice of journal.invoices) {
      if (invoice.invoiceDate <= asOf) {
        receivable += outstanding(journal, invoice.id, asOf);
      }
    }
    let cash = 0n;
    for (const payment of journal.payments) {
      if (payment.date <= asOf) {
        cash += payment.amountMinor;
      }
    }
    for (const item of journal.expenses) {
      if (item.date <= asOf) {
        cash -= item.totalMinor;
      }
    }
    return table(journal, "Balance sheet", [
      { label: "receivable", amountMinor: receivable },
      { label: "cash", amountMinor: cash },
    ]);
  }

  async receivableAging(asOf: string): Promise<ReportTable> {
    assertDate(asOf, "asOf");
    const journal = await this.load();
    const rows = journal.invoices
      .filter((invoice) => invoice.invoiceDate <= asOf)
      .map((invoice) => ({
        label: invoice.reference,
        amountMinor: outstanding(journal, invoice.id, asOf),
      }))
      .filter((row) => row.amountMinor > 0n)
      .sort((left, right) => compareText(left.label, right.label));
    return table(journal, "Receivable aging", rows);
  }

  async salesTaxLiability(q: ReportQuery): Promise<ReportTable> {
    assertRange(q);
    const journal = await this.load();
    const byCode = new Map<string, bigint>();
    const add = (code: string, amount: bigint): void => {
      byCode.set(code, (byCode.get(code) ?? 0n) + amount);
    };
    for (const invoice of journal.invoices) {
      if (!within(invoice.invoiceDate, q)) {
        continue;
      }
      for (const line of invoice.lines) {
        add(requireTax(journal, line.taxRateId).code, line.taxMinor);
      }
    }
    for (const item of journal.expenses) {
      if (!within(item.date, q)) {
        continue;
      }
      for (const line of item.lines) {
        add(requireTax(journal, line.taxRateId).code, -line.taxMinor);
      }
    }
    const rows = [...byCode.entries()]
      .sort((left, right) => compareText(left[0], right[0]))
      .map(([label, amountMinor]) => ({ label, amountMinor }));
    const payable = rows.reduce((total, row) => total + row.amountMinor, 0n);
    rows.push({ label: "payable", amountMinor: payable });
    return table(journal, "Sales tax liability", rows);
  }

  async lockPeriod(upTo: string, reason: string): Promise<void> {
    unsupported("lockPeriod", upTo, reason);
  }

  async findByReference(
    kind: LedgerKind,
    ref: string,
  ): Promise<LedgerRef | null> {
    assertKind(kind);
    const reference = ref.trim();
    const journal = await this.load();
    switch (kind) {
      case "customer": {
        const customer = journal.customers.find(
          (item) => item.reference === reference,
        );
        return customer === undefined ? null : { kind, id: customer.id };
      }
      case "invoice": {
        const invoice = journal.invoices.find(
          (item) => item.reference === reference,
        );
        return invoice === undefined ? null : { kind, id: invoice.id };
      }
      case "payment": {
        const payment = journal.payments.find(
          (item) => item.reference === reference,
        );
        return payment === undefined ? null : { kind, id: payment.id };
      }
      case "expense": {
        const expense = journal.expenses.find(
          (item) => item.reference === reference,
        );
        return expense === undefined ? null : { kind, id: expense.id };
      }
      default: {
        const unexpected: never = kind;
        throw new LedgerError("INVALID", `Unknown kind ${String(unexpected)}`);
      }
    }
  }

  private async load(): Promise<Journal> {
    const path = join(this.directory, FILE_NAME);
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error: unknown) {
      if (isMissing(error)) {
        return {
          title: this.orgName,
          currency: this.baseCurrency,
          accounts: [],
          taxes: [],
          customers: [],
          invoices: [],
          payments: [],
          expenses: [],
        };
      }
      throw error;
    }
    const journal = parseJournal(text);
    if (
      journal.title !== this.orgName ||
      journal.currency !== this.baseCurrency
    ) {
      throw new LedgerError(
        "CONFLICT",
        "The ledger file belongs to another book",
      );
    }
    return journal;
  }

  private async save(journal: Journal): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const path = join(this.directory, FILE_NAME);
    const temporary = `${path}.tmp`;
    await writeFile(temporary, renderJournal(journal), "utf8");
    await rename(temporary, path);
  }

  private assertCurrency(currency: string): void {
    if (currency.trim().toUpperCase() !== this.baseCurrency) {
      throw new LedgerError("INVALID", "currency does not match the book");
    }
  }
}

function postSaleLine(
  journal: Journal,
  entry: InvoiceEntry,
  inclusive: boolean,
): InvoiceLineRecord {
  const description = requiredText(entry.description, "description");
  if (typeof entry.quantity !== "bigint" || entry.quantity <= 0n) {
    throw new LedgerError("INVALID", "quantity must be a positive integer");
  }
  assertMinor(entry.unitMinor, "unitMinor");
  if (entry.unitMinor < 0n) {
    throw new LedgerError("INVALID", "unitMinor cannot be negative");
  }
  const rate = requireTax(journal, entry.taxRateId);
  if (rate.direction !== "output") {
    throw new LedgerError("INVALID", "Invoice tax rate must be an output rate");
  }
  const base = entry.quantity * entry.unitMinor;
  const taxMinor = inclusive
    ? vatFromInclusive(base, rate.rateBp)
    : vatFromExclusive(base, rate.rateBp);
  const netMinor = inclusive ? base - taxMinor : base;
  return {
    description,
    quantity: entry.quantity,
    unitMinor: entry.unitMinor,
    taxRateId: rate.id,
    netMinor,
    taxMinor,
    totalMinor: netMinor + taxMinor,
  };
}

function postExpenseLine(
  journal: Journal,
  entry: ExpenseEntry,
  inclusive: boolean,
): ExpenseLineRecord {
  const description = requiredText(entry.description, "description");
  assertPositive(entry.amountMinor, "amountMinor");
  const account = journal.accounts.find((item) => item.id === entry.accountId);
  if (account === undefined) {
    throw new LedgerError("NOT_FOUND", "Account not found");
  }
  if (account.type !== "expense") {
    throw new LedgerError("INVALID", "Expense line needs an expense account");
  }
  const rate = requireTax(journal, entry.taxRateId);
  if (rate.direction !== "input") {
    throw new LedgerError("INVALID", "Expense tax rate must be an input rate");
  }
  const taxMinor = inclusive
    ? vatFromInclusive(entry.amountMinor, rate.rateBp)
    : vatFromExclusive(entry.amountMinor, rate.rateBp);
  const netMinor = inclusive ? entry.amountMinor - taxMinor : entry.amountMinor;
  return {
    accountId: account.id,
    description,
    taxRateId: rate.id,
    netMinor,
    taxMinor,
    totalMinor: netMinor + taxMinor,
  };
}

function outstanding(
  journal: Journal,
  invoiceId: string,
  asOf?: string,
): bigint {
  const invoice = journal.invoices.find((item) => item.id === invoiceId);
  if (invoice === undefined) {
    throw new LedgerError("NOT_FOUND", "Invoice not found");
  }
  let paid = 0n;
  for (const payment of journal.payments) {
    if (payment.invoiceId !== invoiceId) {
      continue;
    }
    if (asOf !== undefined && payment.date > asOf) {
      continue;
    }
    paid += payment.amountMinor;
  }
  const left = invoice.totalMinor - paid;
  return left < 0n ? 0n : left;
}

function requireTax(journal: Journal, id: string): Journal["taxes"][number] {
  const tax = journal.taxes.find((item) => item.id === id);
  if (tax === undefined) {
    throw new LedgerError("NOT_FOUND", "Tax rate not found");
  }
  return tax;
}

function toAccount(account: Journal["accounts"][number]): Account {
  return {
    id: account.id,
    name: account.name,
    code: account.code,
    type: account.type,
    currency: account.currency,
    ...(account.detailType !== undefined
      ? { detailType: account.detailType }
      : {}),
  };
}

function toTax(tax: Journal["taxes"][number]): TaxRate {
  return {
    id: tax.id,
    name: tax.name,
    code: tax.code,
    rateBp: tax.rateBp,
    direction: tax.direction,
  };
}

function toCustomer(customer: CustomerRecord): Customer {
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
  };
}

function toInvoice(invoice: InvoiceRecord): Invoice {
  return {
    id: invoice.id,
    reference: invoice.reference,
    customerId: invoice.customerId,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    currency: invoice.currency,
    inclusive: invoice.inclusive,
    netMinor: invoice.netMinor,
    taxMinor: invoice.taxMinor,
    totalMinor: invoice.totalMinor,
    entries: invoice.lines.map((line) => ({ ...line })),
    sent: invoice.sent,
  };
}

function toPayment(payment: PaymentRecord): Payment {
  return {
    id: payment.id,
    reference: payment.reference,
    customerId: payment.customerId,
    invoiceId: payment.invoiceId,
    date: payment.date,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
  };
}

function toExpense(expense: ExpenseRecord): Expense {
  return {
    id: expense.id,
    reference: expense.reference,
    payee: expense.payee,
    date: expense.date,
    currency: expense.currency,
    netMinor: expense.netMinor,
    taxMinor: expense.taxMinor,
    totalMinor: expense.totalMinor,
  };
}

function table(
  journal: Journal,
  title: string,
  rows: ReportTable["rows"],
): ReportTable {
  return { title, currency: journal.currency, rows };
}

function within(date: string, range: ReportQuery): boolean {
  return date >= range.from && date <= range.to;
}

function sum<T>(rows: readonly T[], pick: (row: T) => bigint): bigint {
  return rows.reduce((total, row) => total + pick(row), 0n);
}

function unsupported(name: string, ...details: unknown[]): never {
  void details;
  throw new LedgerError("INVALID", `Beancount files do not implement ${name}`);
}

function isMissing(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

function requiredText(value: string, label: string): string {
  const text = value.trim();
  if (text.length === 0) {
    throw new LedgerError("INVALID", `${label} is required`);
  }
  return text;
}

function assertMinor(value: bigint, label: string): void {
  if (typeof value !== "bigint") {
    throw new LedgerError(
      "INVALID",
      `${label} must be an integer number of minor units`,
    );
  }
}

function assertPositive(value: bigint, label: string): void {
  assertMinor(value, label);
  if (value <= 0n) {
    throw new LedgerError("INVALID", `${label} must be a positive integer`);
  }
}

function assertRateBp(rateBp: number): void {
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new LedgerError(
      "INVALID",
      "rateBp must be an integer from 0 to 10000",
    );
  }
}

function assertDate(value: string, label: string): void {
  if (!DATE.test(value)) {
    throw new LedgerError("INVALID", `${label} must be a calendar date`);
  }
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new LedgerError("INVALID", `${label} must be a calendar date`);
  }
}

function assertRange(range: ReportQuery): void {
  assertDate(range.from, "from");
  assertDate(range.to, "to");
  if (range.to < range.from) {
    throw new LedgerError("INVALID", "to is before from");
  }
}

function assertAccountType(type: AccountType): void {
  switch (type) {
    case "asset":
    case "liability":
    case "equity":
    case "income":
    case "expense":
      return;
    default: {
      const unexpected: never = type;
      throw new LedgerError(
        "INVALID",
        `Unknown account type ${String(unexpected)}`,
      );
    }
  }
}

function assertDirection(direction: TaxDirection): void {
  switch (direction) {
    case "output":
    case "input":
      return;
    default: {
      const unexpected: never = direction;
      throw new LedgerError(
        "INVALID",
        `Unknown tax direction ${String(unexpected)}`,
      );
    }
  }
}

function assertSend(how: SendSpec["how"]): void {
  switch (how) {
    case "deliver":
    case "mail":
      return;
    default: {
      const unexpected: never = how;
      throw new LedgerError(
        "INVALID",
        `Unknown send method ${String(unexpected)}`,
      );
    }
  }
}

function assertKind(kind: LedgerKind): void {
  switch (kind) {
    case "customer":
    case "invoice":
    case "payment":
    case "expense":
      return;
    default: {
      const unexpected: never = kind;
      throw new LedgerError("INVALID", `Unknown kind ${String(unexpected)}`);
    }
  }
}

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}
