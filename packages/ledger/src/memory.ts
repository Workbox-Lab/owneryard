import { randomUUID } from "node:crypto";

import { vatFromExclusive, vatFromInclusive } from "@tallyhand/core";

import { LedgerError } from "./errors.js";
import type {
  Account,
  AccountSpec,
  AccountType,
  BankLine,
  Categorisation,
  Customer,
  DateRange,
  Expense,
  ExpenseEntry,
  FileRef,
  Invoice,
  InvoiceEntry,
  InvoiceQuery,
  InvoiceSummary,
  LedgerAdapter,
  LedgerKind,
  LedgerRef,
  NewCustomer,
  NewExpense,
  NewInvoice,
  NewPayment,
  Payment,
  PostedInvoiceEntry,
  Reconciliation,
  ReconcileInput,
  ReportQuery,
  ReportTable,
  SendSpec,
  TaxDirection,
  TaxRate,
  TaxRateSpec,
} from "./types.js";

export type MemoryLedgerOptions = {
  orgName: string;
  baseCurrency: string;
};

type PostedExpenseEntry = {
  accountId: string;
  description: string;
  taxRateId: string;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
};

type StoredExpense = Expense & { entries: readonly PostedExpenseEntry[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const CSV_HEADER = "date,description,amount_minor";

/**
 * In-memory ledger. Amounts are integer minor units. Currency and tax rates
 * are arguments: this adapter does not name a country.
 */
export function createMemoryLedger(
  options: MemoryLedgerOptions,
): LedgerAdapter {
  return new MemoryLedger(options);
}

class MemoryLedger implements LedgerAdapter {
  readonly kind = "memory" as const;
  private readonly orgName: string;
  private readonly baseCurrency: string;
  private readonly accounts = new Map<string, Account>();
  private readonly accountsByCode = new Map<string, string>();
  private readonly taxRates = new Map<string, TaxRate>();
  private readonly taxRatesByCode = new Map<string, string>();
  private readonly customers = new Map<string, Customer>();
  private readonly invoices = new Map<string, Invoice>();
  private readonly payments = new Map<string, Payment>();
  private readonly expenses = new Map<string, StoredExpense>();
  private readonly lines = new Map<string, BankLine>();
  private readonly reconciliations = new Map<string, Reconciliation>();
  private readonly refs = new Map<string, LedgerRef>();
  private readonly files = new Map<string, FileRef[]>();
  private lockedUntil: string | null = null;

  constructor(options: MemoryLedgerOptions) {
    const orgName = options.orgName.trim();
    if (orgName.length === 0) {
      throw new LedgerError("INVALID", "orgName is required");
    }
    const baseCurrency = options.baseCurrency.trim().toUpperCase();
    if (!CURRENCY.test(baseCurrency)) {
      throw new LedgerError("INVALID", "baseCurrency must be three letters");
    }
    this.orgName = orgName;
    this.baseCurrency = baseCurrency;
  }

  async health(): Promise<{
    ok: boolean;
    version: string;
    orgName: string;
    baseCurrency: string;
  }> {
    return {
      ok: true,
      version: "memory",
      orgName: this.orgName,
      baseCurrency: this.baseCurrency,
    };
  }

  async listAccounts(q?: { type?: AccountType }): Promise<Account[]> {
    const type = q?.type;
    if (type !== undefined) {
      assertAccountType(type);
    }
    const rows = [...this.accounts.values()].filter(
      (account) => type === undefined || account.type === type,
    );
    rows.sort((left, right) => compareText(left.code, right.code));
    return rows.map(copyAccount);
  }

  async ensureAccount(spec: AccountSpec): Promise<Account> {
    assertAccountType(spec.type);
    const name = requiredText(spec.name, "name");
    const code = requiredText(spec.code, "code");
    this.assertCurrency(spec.currency);
    const existingId = this.accountsByCode.get(code);
    if (existingId !== undefined) {
      const existing = this.accounts.get(existingId);
      if (existing === undefined) {
        throw new LedgerError(
          "INVALID",
          "Account code points at a missing account",
        );
      }
      return copyAccount(existing);
    }
    const account: Account = {
      id: randomUUID(),
      name,
      code,
      type: spec.type,
      currency: this.baseCurrency,
      ...(spec.detailType !== undefined ? { detailType: spec.detailType } : {}),
    };
    this.accounts.set(account.id, account);
    this.accountsByCode.set(code, account.id);
    return copyAccount(account);
  }

  async listTaxRates(): Promise<TaxRate[]> {
    const rows = [...this.taxRates.values()];
    rows.sort((left, right) => compareText(left.code, right.code));
    return rows.map(copyTaxRate);
  }

  async ensureTaxRate(spec: TaxRateSpec): Promise<TaxRate> {
    assertDirection(spec.direction);
    assertRateBp(spec.rateBp);
    const name = requiredText(spec.name, "name");
    const code = requiredText(spec.code, "code");
    const existingId = this.taxRatesByCode.get(code);
    if (existingId !== undefined) {
      const existing = this.taxRates.get(existingId);
      if (existing === undefined) {
        throw new LedgerError("INVALID", "Tax code points at a missing rate");
      }
      if (
        existing.rateBp !== spec.rateBp ||
        existing.direction !== spec.direction
      ) {
        throw new LedgerError(
          "CONFLICT",
          "Tax code already has a different rate",
        );
      }
      return copyTaxRate(existing);
    }
    const rate: TaxRate = {
      id: randomUUID(),
      name,
      code,
      rateBp: spec.rateBp,
      direction: spec.direction,
    };
    this.taxRates.set(rate.id, rate);
    this.taxRatesByCode.set(code, rate.id);
    return copyTaxRate(rate);
  }

  async findCustomers(query: string, limit: number): Promise<Customer[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new LedgerError("INVALID", "limit must be a positive integer");
    }
    const needle = query.trim().toLowerCase();
    const rows = [...this.customers.values()].filter(
      (customer) =>
        needle.length === 0 || customer.name.toLowerCase().includes(needle),
    );
    rows.sort((left, right) => compareText(left.name, right.name));
    return rows.slice(0, limit).map(copyCustomer);
  }

  async createCustomer(input: NewCustomer, ref: string): Promise<Customer> {
    const reference = this.assertRef(ref);
    const prior = this.existing(this.customers, "customer", reference);
    if (prior !== undefined) {
      return copyCustomer(prior);
    }
    const customer: Customer = {
      id: randomUUID(),
      name: requiredText(input.name, "name"),
      email: input.email ?? null,
    };
    this.customers.set(customer.id, customer);
    this.remember("customer", reference, customer.id);
    return copyCustomer(customer);
  }

  async createInvoice(input: NewInvoice, ref: string): Promise<Invoice> {
    const reference = this.assertRef(ref);
    const prior = this.existing(this.invoices, "invoice", reference);
    if (prior !== undefined) {
      return copyInvoice(prior);
    }
    this.assertOpen(input.invoiceDate);
    assertDate(input.dueDate, "dueDate");
    if (input.dueDate < input.invoiceDate) {
      throw new LedgerError("INVALID", "dueDate is before invoiceDate");
    }
    this.assertCurrency(input.currency);
    if (this.customers.get(input.customerId) === undefined) {
      throw new LedgerError("NOT_FOUND", "Customer not found");
    }
    if (input.entries.length === 0) {
      throw new LedgerError("INVALID", "Invoice needs a line");
    }
    const entries = input.entries.map((entry) =>
      this.postSaleLine(entry, input.inclusive),
    );
    const invoice: Invoice = {
      id: randomUUID(),
      reference,
      customerId: input.customerId,
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      currency: this.baseCurrency,
      inclusive: input.inclusive,
      netMinor: sum(entries, (entry) => entry.netMinor),
      taxMinor: sum(entries, (entry) => entry.taxMinor),
      totalMinor: sum(entries, (entry) => entry.totalMinor),
      entries,
      sent: false,
    };
    this.invoices.set(invoice.id, invoice);
    this.remember("invoice", reference, invoice.id);
    return copyInvoice(invoice);
  }

  async getInvoice(id: string): Promise<Invoice> {
    const invoice = this.invoices.get(id);
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    return copyInvoice(invoice);
  }

  async listInvoices(q: InvoiceQuery): Promise<InvoiceSummary[]> {
    if (q.from !== undefined) {
      assertDate(q.from, "from");
    }
    if (q.to !== undefined) {
      assertDate(q.to, "to");
    }
    const rows = [...this.invoices.values()].filter((invoice) => {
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
    });
    rows.sort((left, right) =>
      compareText(left.invoiceDate, right.invoiceDate),
    );
    return rows.map((invoice) => ({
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
    const invoice = this.invoices.get(id);
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    invoice.sent = true;
  }

  async recordPayment(input: NewPayment, ref: string): Promise<Payment> {
    const reference = this.assertRef(ref);
    const prior = this.existing(this.payments, "payment", reference);
    if (prior !== undefined) {
      return copyPayment(prior);
    }
    this.assertOpen(input.date);
    this.assertCurrency(input.currency);
    assertPositive(input.amountMinor, "amountMinor");
    const invoice = this.invoices.get(input.invoiceId);
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    if (invoice.customerId !== input.customerId) {
      throw new LedgerError(
        "INVALID",
        "Payment customer does not match the invoice",
      );
    }
    if (input.amountMinor > this.outstanding(invoice.id)) {
      throw new LedgerError(
        "INVALID",
        "Payment is more than the amount outstanding",
      );
    }
    const payment: Payment = {
      id: randomUUID(),
      reference,
      customerId: input.customerId,
      invoiceId: input.invoiceId,
      date: input.date,
      amountMinor: input.amountMinor,
      currency: this.baseCurrency,
    };
    this.payments.set(payment.id, payment);
    this.remember("payment", reference, payment.id);
    return copyPayment(payment);
  }

  async createExpense(input: NewExpense, ref: string): Promise<Expense> {
    const reference = this.assertRef(ref);
    const prior = this.existing(this.expenses, "expense", reference);
    if (prior !== undefined) {
      return copyExpense(prior);
    }
    this.assertOpen(input.date);
    this.assertCurrency(input.currency);
    const payee = requiredText(input.payee, "payee");
    if (input.entries.length === 0) {
      throw new LedgerError("INVALID", "Expense needs a line");
    }
    const entries = input.entries.map((entry) =>
      this.postExpenseLine(entry, input.inclusive),
    );
    const expense: StoredExpense = {
      id: randomUUID(),
      reference,
      payee,
      date: input.date,
      currency: this.baseCurrency,
      netMinor: sum(entries, (entry) => entry.netMinor),
      taxMinor: sum(entries, (entry) => entry.taxMinor),
      totalMinor: sum(entries, (entry) => entry.totalMinor),
      entries,
    };
    this.expenses.set(expense.id, expense);
    this.remember("expense", reference, expense.id);
    return copyExpense(expense);
  }

  async attachDocument(target: LedgerRef, file: FileRef): Promise<void> {
    this.requireTarget(target);
    const filename = requiredText(file.filename, "filename");
    const mime = requiredText(file.mime, "mime");
    if (!(file.bytes instanceof Uint8Array) || file.bytes.byteLength === 0) {
      throw new LedgerError("INVALID", "file bytes are required");
    }
    const key = recordKey(target.kind, target.id);
    const stored = this.files.get(key) ?? [];
    stored.push({
      filename,
      mime,
      bytes: new Uint8Array(file.bytes),
    });
    this.files.set(key, stored);
  }

  async importBankLines(
    bankAccountId: string,
    csv: Buffer,
  ): Promise<{ imported: number }> {
    this.requireAsset(bankAccountId);
    const rows = parseCsv(csv);
    for (const row of rows) {
      this.assertOpen(row.date);
    }
    for (const row of rows) {
      const line: BankLine = {
        id: randomUUID(),
        bankAccountId,
        date: row.date,
        amountMinor: row.amountMinor,
        description: row.description,
        status: "uncategorised",
        accountId: null,
        taxRateId: null,
        matched: null,
      };
      this.lines.set(line.id, line);
    }
    return { imported: rows.length };
  }

  async listUncategorised(
    bankAccountId: string,
    q?: DateRange,
  ): Promise<BankLine[]> {
    this.requireAsset(bankAccountId);
    if (q?.from !== undefined) {
      assertDate(q.from, "from");
    }
    if (q?.to !== undefined) {
      assertDate(q.to, "to");
    }
    const rows = [...this.lines.values()].filter((line) => {
      if (
        line.bankAccountId !== bankAccountId ||
        line.status !== "uncategorised"
      ) {
        return false;
      }
      if (q?.from !== undefined && line.date < q.from) {
        return false;
      }
      if (q?.to !== undefined && line.date > q.to) {
        return false;
      }
      return true;
    });
    rows.sort((left, right) => compareText(left.date, right.date));
    return rows.map(copyLine);
  }

  async categorise(lines: Categorisation[]): Promise<void> {
    for (const item of lines) {
      const line = this.lines.get(item.lineId);
      if (line === undefined) {
        throw new LedgerError("NOT_FOUND", "Bank line not found");
      }
      if (line.status === "matched") {
        throw new LedgerError("CONFLICT", "Bank line is already matched");
      }
      this.requireAccount(item.accountId);
      this.requireTaxRate(item.taxRateId);
      line.accountId = item.accountId;
      line.taxRateId = item.taxRateId;
      line.status = "categorised";
    }
  }

  async match(lineId: string, target: LedgerRef): Promise<void> {
    const line = this.lines.get(lineId);
    if (line === undefined) {
      throw new LedgerError("NOT_FOUND", "Bank line not found");
    }
    if (line.status === "matched") {
      throw new LedgerError("CONFLICT", "Bank line is already matched");
    }
    this.requireTarget(target);
    line.matched = { kind: target.kind, id: target.id };
    line.status = "matched";
  }

  async createReconciliation(input: ReconcileInput): Promise<Reconciliation> {
    this.requireAsset(input.bankAccountId);
    assertDate(input.statementDate, "statementDate");
    assertMinor(input.closingMinor, "closingMinor");
    const reconciliation: Reconciliation = {
      id: randomUUID(),
      bankAccountId: input.bankAccountId,
      statementDate: input.statementDate,
      closingMinor: input.closingMinor,
    };
    this.reconciliations.set(reconciliation.id, reconciliation);
    return { ...reconciliation };
  }

  async profitLoss(q: ReportQuery): Promise<ReportTable> {
    this.assertRange(q);
    let income = 0n;
    let expense = 0n;
    for (const invoice of this.invoices.values()) {
      if (within(invoice.invoiceDate, q)) {
        income += invoice.netMinor;
      }
    }
    for (const item of this.expenses.values()) {
      if (within(item.date, q)) {
        expense += item.netMinor;
      }
    }
    return table("Profit and loss", this.baseCurrency, [
      { label: "income", amountMinor: income },
      { label: "expense", amountMinor: expense },
      { label: "net", amountMinor: income - expense },
    ]);
  }

  async cashFlow(q: ReportQuery): Promise<ReportTable> {
    this.assertRange(q);
    let received = 0n;
    let spent = 0n;
    for (const payment of this.payments.values()) {
      if (within(payment.date, q)) {
        received += payment.amountMinor;
      }
    }
    for (const item of this.expenses.values()) {
      if (within(item.date, q)) {
        spent += item.totalMinor;
      }
    }
    return table("Cash flow", this.baseCurrency, [
      { label: "in", amountMinor: received },
      { label: "out", amountMinor: spent },
      { label: "net", amountMinor: received - spent },
    ]);
  }

  async balanceSheet(asOf: string): Promise<ReportTable> {
    assertDate(asOf, "asOf");
    let receivable = 0n;
    for (const invoice of this.invoices.values()) {
      if (invoice.invoiceDate <= asOf) {
        receivable += this.outstanding(invoice.id, asOf);
      }
    }
    let cash = 0n;
    for (const payment of this.payments.values()) {
      if (payment.date <= asOf) {
        cash += payment.amountMinor;
      }
    }
    for (const item of this.expenses.values()) {
      if (item.date <= asOf) {
        cash -= item.totalMinor;
      }
    }
    return table("Balance sheet", this.baseCurrency, [
      { label: "receivable", amountMinor: receivable },
      { label: "cash", amountMinor: cash },
    ]);
  }

  async receivableAging(asOf: string): Promise<ReportTable> {
    assertDate(asOf, "asOf");
    const rows = [...this.invoices.values()]
      .filter((invoice) => invoice.invoiceDate <= asOf)
      .map((invoice) => ({
        label: invoice.reference,
        amountMinor: this.outstanding(invoice.id, asOf),
      }))
      .filter((row) => row.amountMinor > 0n);
    rows.sort((left, right) => compareText(left.label, right.label));
    return table("Receivable aging", this.baseCurrency, rows);
  }

  async salesTaxLiability(q: ReportQuery): Promise<ReportTable> {
    this.assertRange(q);
    const byCode = new Map<string, bigint>();
    const add = (code: string, amount: bigint): void => {
      byCode.set(code, (byCode.get(code) ?? 0n) + amount);
    };
    for (const invoice of this.invoices.values()) {
      if (!within(invoice.invoiceDate, q)) {
        continue;
      }
      for (const entry of invoice.entries) {
        add(this.requireTaxRate(entry.taxRateId).code, entry.taxMinor);
      }
    }
    for (const item of this.expenses.values()) {
      if (!within(item.date, q)) {
        continue;
      }
      for (const entry of item.entries) {
        add(this.requireTaxRate(entry.taxRateId).code, -entry.taxMinor);
      }
    }
    const rows = [...byCode.entries()]
      .sort((left, right) => compareText(left[0], right[0]))
      .map(([label, amountMinor]) => ({ label, amountMinor }));
    const payable = rows.reduce((total, row) => total + row.amountMinor, 0n);
    rows.push({ label: "payable", amountMinor: payable });
    return table("Sales tax liability", this.baseCurrency, rows);
  }

  async lockPeriod(upTo: string, reason: string): Promise<void> {
    assertDate(upTo, "upTo");
    requiredText(reason, "reason");
    if (this.lockedUntil === null || upTo > this.lockedUntil) {
      this.lockedUntil = upTo;
    }
  }

  async findByReference(
    kind: LedgerKind,
    ref: string,
  ): Promise<LedgerRef | null> {
    assertKind(kind);
    const hit = this.refs.get(refKey(kind, ref.trim()));
    if (hit === undefined) {
      return null;
    }
    return { kind: hit.kind, id: hit.id };
  }

  private postSaleLine(
    entry: InvoiceEntry,
    inclusive: boolean,
  ): PostedInvoiceEntry {
    const description = requiredText(entry.description, "description");
    if (typeof entry.quantity !== "bigint" || entry.quantity <= 0n) {
      throw new LedgerError("INVALID", "quantity must be a positive integer");
    }
    assertMinor(entry.unitMinor, "unitMinor");
    if (entry.unitMinor < 0n) {
      throw new LedgerError("INVALID", "unitMinor cannot be negative");
    }
    const rate = this.requireTaxRate(entry.taxRateId);
    if (rate.direction !== "output") {
      throw new LedgerError(
        "INVALID",
        "Invoice tax rate must be an output rate",
      );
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

  private postExpenseLine(
    entry: ExpenseEntry,
    inclusive: boolean,
  ): PostedExpenseEntry {
    const description = requiredText(entry.description, "description");
    assertPositive(entry.amountMinor, "amountMinor");
    const account = this.requireAccount(entry.accountId);
    if (account.type !== "expense") {
      throw new LedgerError("INVALID", "Expense line needs an expense account");
    }
    const rate = this.requireTaxRate(entry.taxRateId);
    if (rate.direction !== "input") {
      throw new LedgerError(
        "INVALID",
        "Expense tax rate must be an input rate",
      );
    }
    const taxMinor = inclusive
      ? vatFromInclusive(entry.amountMinor, rate.rateBp)
      : vatFromExclusive(entry.amountMinor, rate.rateBp);
    const netMinor = inclusive
      ? entry.amountMinor - taxMinor
      : entry.amountMinor;
    return {
      accountId: account.id,
      description,
      taxRateId: rate.id,
      netMinor,
      taxMinor,
      totalMinor: netMinor + taxMinor,
    };
  }

  private outstanding(invoiceId: string, asOf?: string): bigint {
    const invoice = this.invoices.get(invoiceId);
    if (invoice === undefined) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    let paid = 0n;
    for (const payment of this.payments.values()) {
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

  private existing<T extends { id: string }>(
    store: Map<string, T>,
    kind: LedgerKind,
    ref: string,
  ): T | undefined {
    const hit = this.refs.get(refKey(kind, ref));
    if (hit === undefined) {
      return undefined;
    }
    const record = store.get(hit.id);
    if (record === undefined) {
      throw new LedgerError("INVALID", "Reference points at a missing record");
    }
    return record;
  }

  private remember(kind: LedgerKind, ref: string, id: string): void {
    this.refs.set(refKey(kind, ref), { kind, id });
  }

  private requireAccount(id: string): Account {
    const account = this.accounts.get(id);
    if (account === undefined) {
      throw new LedgerError("NOT_FOUND", "Account not found");
    }
    return account;
  }

  private requireAsset(id: string): Account {
    const account = this.requireAccount(id);
    if (account.type !== "asset") {
      throw new LedgerError("INVALID", "Bank lines need an asset account");
    }
    return account;
  }

  private requireTaxRate(id: string): TaxRate {
    const rate = this.taxRates.get(id);
    if (rate === undefined) {
      throw new LedgerError("NOT_FOUND", "Tax rate not found");
    }
    return rate;
  }

  private requireTarget(target: LedgerRef): void {
    if (!this.hasRecord(target.kind, target.id)) {
      throw new LedgerError("NOT_FOUND", "Ledger record not found");
    }
  }

  private hasRecord(kind: LedgerKind, id: string): boolean {
    switch (kind) {
      case "customer":
        return this.customers.has(id);
      case "invoice":
        return this.invoices.has(id);
      case "payment":
        return this.payments.has(id);
      case "expense":
        return this.expenses.has(id);
      default: {
        const unexpected: never = kind;
        throw new LedgerError("INVALID", `Unknown kind ${String(unexpected)}`);
      }
    }
  }

  private assertOpen(date: string): void {
    assertDate(date, "date");
    if (this.lockedUntil !== null && date <= this.lockedUntil) {
      throw new LedgerError("LOCKED", "Period is locked");
    }
  }

  private assertRange(q: ReportQuery): void {
    assertDate(q.from, "from");
    assertDate(q.to, "to");
    if (q.from > q.to) {
      throw new LedgerError("INVALID", "from is after to");
    }
  }

  private assertCurrency(currency: string): void {
    if (currency.trim().toUpperCase() !== this.baseCurrency) {
      throw new LedgerError("INVALID", "Currency does not match the ledger");
    }
  }

  private assertRef(ref: string): string {
    const reference = ref.trim();
    if (reference.length === 0) {
      throw new LedgerError("INVALID", "reference is required");
    }
    return reference;
  }
}

function copyAccount(account: Account): Account {
  return { ...account };
}

function copyTaxRate(rate: TaxRate): TaxRate {
  return { ...rate };
}

function copyCustomer(customer: Customer): Customer {
  return { ...customer };
}

function copyInvoice(invoice: Invoice): Invoice {
  return {
    ...invoice,
    entries: invoice.entries.map((entry) => ({ ...entry })),
  };
}

function copyPayment(payment: Payment): Payment {
  return { ...payment };
}

function copyExpense(expense: StoredExpense): Expense {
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

function copyLine(line: BankLine): BankLine {
  return {
    ...line,
    matched: line.matched === null ? null : { ...line.matched },
  };
}

function table(
  title: string,
  currency: string,
  rows: ReportTable["rows"],
): ReportTable {
  return { title, currency, rows };
}

function sum<T>(rows: readonly T[], pick: (row: T) => bigint): bigint {
  return rows.reduce((total, row) => total + pick(row), 0n);
}

function within(date: string, q: ReportQuery): boolean {
  return date >= q.from && date <= q.to;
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

function refKey(kind: LedgerKind, ref: string): string {
  return `${kind}\u0000${ref}`;
}

function recordKey(kind: LedgerKind, id: string): string {
  return `${kind}\u0000${id}`;
}

type CsvRow = {
  date: string;
  description: string;
  amountMinor: bigint;
};

function parseCsv(csv: Buffer): CsvRow[] {
  const text = csv
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .trim();
  if (text.length === 0) {
    throw new LedgerError("INVALID", "CSV is empty");
  }
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const header = lines[0];
  if (header !== CSV_HEADER) {
    throw new LedgerError(
      "INVALID",
      "CSV header must be date,description,amount_minor",
    );
  }
  return lines.slice(1).map((line, index) => {
    const fields = line.split(",");
    if (fields.length !== 3) {
      throw new LedgerError(
        "INVALID",
        `CSV row ${index + 2} must have three fields`,
      );
    }
    const date = fields[0]?.trim() ?? "";
    const description = fields[1]?.trim() ?? "";
    const amount = fields[2]?.trim() ?? "";
    assertDate(date, "date");
    if (description.length === 0) {
      throw new LedgerError(
        "INVALID",
        `CSV row ${index + 2} needs a description`,
      );
    }
    if (!/^-?\d+$/.test(amount)) {
      throw new LedgerError(
        "INVALID",
        `CSV row ${index + 2} amount must be minor units`,
      );
    }
    return { date, description, amountMinor: BigInt(amount) };
  });
}
