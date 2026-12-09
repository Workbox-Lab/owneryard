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
  type FileRef,
  type Invoice,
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
  type ReportRow,
  type ReportTable,
  type SendSpec,
  type TaxDirection,
  type TaxRate,
  type TaxRateSpec,
} from "@tallyhand/ledger";

import { endpoints, expand } from "./endpoints.js";
import type { paths } from "./generated/bigcapital.js";
import {
  BigcapitalHttp,
  isRecord,
  pick,
  pickNumber,
  pickString,
  rowsOf,
} from "./http.js";
import {
  majorToMinor,
  minorToMajor,
  percentToRateBp,
  ratePercent,
} from "./money.js";

export type BigcapitalLedgerOptions = {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
};

/**
 * HTTP adapter for an unmodified Bigcapital server.
 * Amounts crossing the HTTP boundary are converted from integer minor units.
 */
export function createBigcapitalLedger(
  options: BigcapitalLedgerOptions,
): LedgerAdapter {
  return new BigcapitalLedger(options);
}

class BigcapitalLedger implements LedgerAdapter {
  readonly kind = "bigcapital" as const;
  private readonly http: BigcapitalHttp;
  private currency: string | undefined;

  constructor(options: BigcapitalLedgerOptions) {
    if (options.apiKey.trim().length === 0) {
      throw new LedgerError("INVALID", "apiKey is required");
    }
    this.http = new BigcapitalHttp(
      options.baseUrl,
      options.apiKey.trim(),
      options.fetch ?? fetch,
    );
  }

  async health(): Promise<{
    ok: boolean;
    version?: string;
    orgName?: string;
    baseCurrency?: string;
  }> {
    const body = await this.http.request("GET", endpoints.organizationCurrent);
    const metadata =
      isRecord(body) && isRecord(body.metadata) ? body.metadata : {};
    const baseCurrency = pickString(metadata, [
      "base_currency",
      "baseCurrency",
    ]);
    const orgName = pickString(metadata, ["name"]);
    if (baseCurrency !== undefined) {
      this.currency = baseCurrency;
    }
    return {
      ok: true,
      ...(orgName !== undefined ? { orgName } : {}),
      ...(baseCurrency !== undefined ? { baseCurrency } : {}),
    };
  }

  async listAccounts(q?: { type?: AccountType }): Promise<Account[]> {
    if (q?.type !== undefined) {
      assertAccountType(q.type);
    }
    const body = await this.http.request("GET", endpoints.accounts, {
      query: { pageSize: "200" },
    });
    return rowsOf(body)
      .map(toAccount)
      .filter((account) => q?.type === undefined || account.type === q.type);
  }

  async ensureAccount(spec: AccountSpec): Promise<Account> {
    assertAccountType(spec.type);
    const currency = await this.requireCurrency(spec.currency);
    const existing = (await this.listAccounts()).find(
      (account) => account.code === spec.code.trim(),
    );
    if (existing !== undefined) {
      return existing;
    }
    const created = await this.http.request("POST", endpoints.accounts, {
      body: {
        name: required(spec.name, "name"),
        code: required(spec.code, "code"),
        accountType: spec.detailType ?? defaultDetail(spec.type),
        currencyCode: currency,
        active: true,
      },
    });
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Account response was empty");
    }
    return toAccount(created);
  }

  async listTaxRates(): Promise<TaxRate[]> {
    const body = await this.http.request("GET", endpoints.taxRates);
    return rowsOf(body).map((row) => toTaxRate(row, "output"));
  }

  async ensureTaxRate(spec: TaxRateSpec): Promise<TaxRate> {
    assertDirection(spec.direction);
    const code = required(spec.code, "code");
    const existing = (await this.listTaxRates()).find(
      (rate) => rate.code === code,
    );
    if (existing !== undefined) {
      if (existing.rateBp !== spec.rateBp) {
        throw new LedgerError(
          "CONFLICT",
          "Tax code already has a different rate",
        );
      }
      return { ...existing, direction: spec.direction };
    }
    const created = await this.http.request("POST", endpoints.taxRates, {
      body: {
        name: required(spec.name, "name"),
        code,
        rate: ratePercent(spec.rateBp),
        description: required(spec.name, "name"),
        isNonRecoverable: false,
        isCompound: false,
        active: true,
      },
    });
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Tax rate response was empty");
    }
    return toTaxRate(created, spec.direction);
  }

  async findCustomers(query: string, limit: number): Promise<Customer[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new LedgerError("INVALID", "limit must be a positive integer");
    }
    const body = await this.http.request("GET", endpoints.customers, {
      query: {
        searchKeyword: query.trim(),
        pageSize: String(limit),
      },
    });
    return rowsOf(body).slice(0, limit).map(toCustomer);
  }

  async createCustomer(input: NewCustomer, ref: string): Promise<Customer> {
    const reference = required(ref, "reference");
    const found = await this.findByCode(reference);
    if (found !== undefined) {
      return found;
    }
    const currency = await this.requireCurrency();
    const created = await this.http.request("POST", endpoints.customers, {
      body: {
        customerType: "business",
        currencyCode: currency,
        displayName: required(input.name, "name"),
        code: reference,
        ...(input.email !== undefined && input.email !== null
          ? { email: input.email }
          : {}),
      },
    });
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Customer response was empty");
    }
    return toCustomer(created);
  }

  async createInvoice(input: NewInvoice, ref: string): Promise<Invoice> {
    const reference = required(ref, "reference");
    const prior = await this.findInvoice(reference);
    if (prior !== undefined) {
      return prior;
    }
    const currency = await this.requireCurrency(input.currency);
    if (input.entries.length === 0) {
      throw new LedgerError("INVALID", "Invoice needs a line");
    }
    const sellAccountId = await this.accountId("income");
    const created = await this.http.request("POST", endpoints.saleInvoices, {
      body: {
        customerId: numericId(input.customerId),
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate,
        referenceNo: reference,
        isInclusiveTax: input.inclusive,
        currencyCode: currency,
        exchangeRate: 1,
        entries: input.entries.map((entry, index) => ({
          index: index + 1,
          description: required(entry.description, "description"),
          quantity: Number(entry.quantity),
          rate: minorToMajor(entry.unitMinor),
          taxRateId: numericId(entry.taxRateId),
          sellAccountId,
        })),
        attachments: [],
      },
    });
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Invoice response was empty");
    }
    const id = pickString(created, ["id"]);
    if (id === undefined) {
      throw new LedgerError("INVALID", "Invoice response had no id");
    }
    return this.getInvoice(id);
  }

  async getInvoice(id: string): Promise<Invoice> {
    const body = await this.http.request(
      "GET",
      expand(pathOf("saleInvoice"), { id }),
    );
    if (!isRecord(body)) {
      throw new LedgerError("NOT_FOUND", "Invoice not found");
    }
    return toInvoice(body);
  }

  async listInvoices(q: InvoiceQuery): Promise<InvoiceSummary[]> {
    const body = await this.http.request("GET", endpoints.saleInvoices, {
      query: {
        pageSize: "100",
        ...(q.customerId !== undefined ? { searchKeyword: q.customerId } : {}),
      },
    });
    return rowsOf(body)
      .map(toSummary)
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
      });
  }

  async sendInvoice(id: string, how: SendSpec): Promise<void> {
    switch (how.how) {
      case "deliver":
        await this.http.request("PUT", expand(pathOf("deliver"), { id }));
        return;
      case "mail":
        await this.http.request("POST", expand(pathOf("mail"), { id }));
        return;
      default: {
        const unexpected: never = how.how;
        throw new LedgerError(
          "INVALID",
          `Unknown send method ${String(unexpected)}`,
        );
      }
    }
  }

  async recordPayment(input: NewPayment, ref: string): Promise<Payment> {
    const reference = required(ref, "reference");
    const prior = await this.findPayment(reference);
    if (prior !== undefined) {
      return prior;
    }
    const currency = await this.requireCurrency(input.currency);
    const branchId = await this.branchId();
    const invoice = await this.getInvoice(input.invoiceId);
    if (!invoice.sent) {
      await this.sendInvoice(input.invoiceId, { how: "deliver" });
    }
    const created = await this.http.request(
      "POST",
      endpoints.paymentsReceived,
      {
        body: {
          customerId: numericId(input.customerId),
          paymentDate: input.date,
          amount: minorToMajor(input.amountMinor),
          exchangeRate: 1,
          referenceNo: reference,
          depositAccountId: await this.accountId("cash"),
          paymentReceiveNo: reference,
          statement: reference,
          currencyCode: currency,
          ...(branchId !== undefined ? { branchId } : {}),
          entries: [
            {
              invoiceId: numericId(input.invoiceId),
              paymentAmount: minorToMajor(input.amountMinor),
            },
          ],
          attachments: [],
        },
      },
    );
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Payment response was empty");
    }
    return toPayment(created, input.invoiceId);
  }

  async createExpense(input: NewExpense, ref: string): Promise<Expense> {
    const reference = required(ref, "reference");
    const prior = await this.findExpense(reference);
    if (prior !== undefined) {
      return prior;
    }
    const currency = await this.requireCurrency(input.currency);
    if (input.entries.length === 0) {
      throw new LedgerError("INVALID", "Expense needs a line");
    }
    const payeeId = await this.ensureVendor(
      required(input.payee, "payee"),
      currency,
    );
    const branchId = await this.branchId();
    const categories = [];
    let net = 0n;
    let tax = 0n;
    let index = 1;
    for (const entry of input.entries) {
      const rate = await this.taxRateById(entry.taxRateId);
      const base = entry.amountMinor;
      const taxMinor = input.inclusive
        ? vatFromInclusive(base, rate.rateBp)
        : vatFromExclusive(base, rate.rateBp);
      const netMinor = input.inclusive ? base - taxMinor : base;
      categories.push({
        index,
        expenseAccountId: numericId(entry.accountId),
        amount: minorToMajor(netMinor),
        description: required(entry.description, "description"),
      });
      index += 1;
      if (taxMinor !== 0n) {
        if (entry.taxAccountId === undefined) {
          throw new LedgerError(
            "INVALID",
            "A tax amount needs a tax account on the expense line",
          );
        }
        categories.push({
          index,
          expenseAccountId: numericId(entry.taxAccountId),
          amount: minorToMajor(taxMinor),
          description: rate.code,
        });
        index += 1;
      }
      net += netMinor;
      tax += taxMinor;
    }
    const created = await this.http.request("POST", endpoints.expenses, {
      body: {
        referenceNo: reference,
        paymentDate: input.date,
        paymentAccountId: await this.accountId("cash"),
        description: required(input.payee, "payee"),
        exchangeRate: 1,
        currencyCode: currency,
        publish: true,
        payeeId,
        ...(branchId !== undefined ? { branchId } : {}),
        categories,
        attachments: [],
      },
    });
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Expense response was empty");
    }
    return toExpense(created, net, tax);
  }

  async attachDocument(target: LedgerRef, file: FileRef): Promise<void> {
    assertKind(target.kind);
    if (file.bytes.byteLength === 0) {
      throw new LedgerError("INVALID", "file bytes are required");
    }
    await this.http.upload(endpoints.attachments, {
      filename: required(file.filename, "filename"),
      mime: required(file.mime, "mime"),
      bytes: file.bytes,
    });
  }

  async importBankLines(
    bankAccountId: string,
    csv: Buffer,
  ): Promise<{ imported: number }> {
    throw new LedgerError(
      "INVALID",
      `The pinned OpenAPI schema does not name an import resource, so ${csv.byteLength} bytes for account ${bankAccountId} were not sent`,
    );
  }

  async listUncategorised(
    bankAccountId: string,
    range?: DateRange,
  ): Promise<BankLine[]> {
    void range;
    const body = await this.http.request(
      "GET",
      expand(endpoints.uncategorized, { accountId: bankAccountId }),
    );
    return rowsOf(body).map((row) => toBankLine(row, bankAccountId));
  }

  async categorise(lines: Categorisation[]): Promise<void> {
    if (lines.length === 0) {
      return;
    }
    const first = lines[0];
    if (first === undefined) {
      return;
    }
    await this.http.request("POST", endpoints.categorize, {
      body: {
        uncategorizedTransactionIds: lines.map((line) =>
          numericId(line.lineId),
        ),
        creditAccountId: numericId(first.accountId),
        date: new Date().toISOString().slice(0, 10),
        transactionType: "deposit",
      },
    });
  }

  async match(lineId: string, target: LedgerRef): Promise<void> {
    assertKind(target.kind);
    if (target.kind !== "invoice") {
      throw new LedgerError(
        "INVALID",
        "The pinned schema example only names a sale invoice match",
      );
    }
    await this.http.request("POST", endpoints.match, {
      body: {
        uncategorizedTransactions: [numericId(lineId)],
        matchedTransactions: [
          { referenceType: "SaleInvoice", referenceId: numericId(target.id) },
        ],
      },
    });
  }

  async createReconciliation(input: ReconcileInput): Promise<Reconciliation> {
    const created = await this.http.request("POST", endpoints.reconciliations, {
      body: {
        accountId: numericId(input.bankAccountId),
        startDate: input.statementDate,
        endDate: input.statementDate,
        endingBalance: minorToMajor(input.closingMinor),
      },
    });
    const id = isRecord(created) ? pickString(created, ["id"]) : undefined;
    return {
      id: id ?? input.bankAccountId,
      bankAccountId: input.bankAccountId,
      statementDate: input.statementDate,
      closingMinor: input.closingMinor,
    };
  }

  async profitLoss(q: ReportQuery): Promise<ReportTable> {
    void q;
    const currency = await this.requireCurrency();
    const body = await this.http.request("GET", endpoints.profitLoss, {
      query: { displayColumnsType: "total", displayColumnsBy: "year" },
    });
    return table("Profit and loss", currency, collectRows(body));
  }

  async cashFlow(q: ReportQuery): Promise<ReportTable> {
    const currency = await this.requireCurrency();
    const body = await this.http.request("GET", endpoints.cashFlow, {
      query: { fromDate: q.from, toDate: q.to },
    });
    return table("Cash flow", currency, collectRows(body));
  }

  async balanceSheet(asOf: string): Promise<ReportTable> {
    const currency = await this.requireCurrency();
    const accounts = await this.listAccounts();
    const body = await this.http.request("GET", endpoints.balanceSheet, {
      query: {
        displayColumnsType: "total",
        displayColumnsBy: "year",
        toDate: asOf,
        accountIds: accounts.map((account) => account.id),
      },
    });
    return table("Balance sheet", currency, collectRows(body));
  }

  async receivableAging(asOf: string): Promise<ReportTable> {
    void asOf;
    const currency = await this.requireCurrency();
    const body = await this.http.request("GET", endpoints.receivableAging);
    return table("Receivable aging", currency, collectRows(body));
  }

  async salesTaxLiability(q: ReportQuery): Promise<ReportTable> {
    const currency = await this.requireCurrency();
    const body = await this.http.request("GET", endpoints.salesTax, {
      query: { fromDate: q.from, toDate: q.to },
    });
    return table("Sales tax liability", currency, collectRows(body));
  }

  async lockPeriod(upTo: string, reason: string): Promise<void> {
    const locking = await this.http.request("GET", endpoints.locking);
    const all =
      isRecord(locking) && isRecord(locking.all) ? locking.all : undefined;
    const moduleName =
      all === undefined ? undefined : pickString(all, ["module"]);
    if (moduleName === undefined) {
      throw new LedgerError("INVALID", "Ledger did not name a locking module");
    }
    await this.http.request("PUT", endpoints.lock, {
      body: {
        module: moduleName,
        reason: required(reason, "reason"),
        lockToDate: upTo,
      },
    });
  }

  async findByReference(
    kind: LedgerKind,
    ref: string,
  ): Promise<LedgerRef | null> {
    assertKind(kind);
    const reference = ref.trim();
    switch (kind) {
      case "customer": {
        const customer = await this.findByCode(reference);
        return customer === undefined ? null : { kind, id: customer.id };
      }
      case "invoice": {
        const invoice = await this.findInvoice(reference);
        return invoice === undefined ? null : { kind, id: invoice.id };
      }
      case "payment": {
        const payment = await this.findPayment(reference);
        return payment === undefined ? null : { kind, id: payment.id };
      }
      case "expense": {
        const expense = await this.findExpense(reference);
        return expense === undefined ? null : { kind, id: expense.id };
      }
      default: {
        const unexpected: never = kind;
        throw new LedgerError("INVALID", `Unknown kind ${String(unexpected)}`);
      }
    }
  }

  private async requireCurrency(expected?: string): Promise<string> {
    if (this.currency === undefined) {
      await this.health();
    }
    const currency = this.currency;
    if (currency === undefined) {
      throw new LedgerError("INVALID", "Ledger did not report a currency");
    }
    if (expected !== undefined && expected.trim().toUpperCase() !== currency) {
      throw new LedgerError("INVALID", "Currency does not match the ledger");
    }
    return currency;
  }

  private async findByCode(code: string): Promise<Customer | undefined> {
    const row = await this.findInList(endpoints.customers, (item) => {
      return pickString(item, ["code"]) === code;
    });
    return row === undefined ? undefined : toCustomer(row);
  }

  private async findInvoice(reference: string): Promise<Invoice | undefined> {
    const row = await this.findInList(endpoints.saleInvoices, (item) => {
      return pickString(item, ["reference_no", "referenceNo"]) === reference;
    });
    if (row === undefined) {
      return undefined;
    }
    const id = pickString(row, ["id"]);
    return id === undefined ? undefined : this.getInvoice(id);
  }

  private async findPayment(reference: string): Promise<Payment | undefined> {
    const row = await this.findInList(endpoints.paymentsReceived, (item) => {
      return pickString(item, ["reference_no", "referenceNo"]) === reference;
    });
    return row === undefined ? undefined : toPayment(row, "");
  }

  private async findExpense(reference: string): Promise<Expense | undefined> {
    const row = await this.findInList(endpoints.expenses, (item) => {
      return pickString(item, ["reference_no", "referenceNo"]) === reference;
    });
    if (row === undefined) {
      return undefined;
    }
    const total = pickNumber(row, ["total_amount", "totalAmount"]) ?? 0;
    return toExpense(row, majorToMinor(total), 0n);
  }

  /**
   * List search does not match stored reference codes, so idempotent creates
   * scan pages and compare the code field.
   */
  private async findInList(
    path: string,
    match: (row: Record<string, unknown>) => boolean,
  ): Promise<Record<string, unknown> | undefined> {
    for (let page = 1; page <= 20; page += 1) {
      const rows = rowsOf(
        await this.http.request("GET", path, {
          query: { page: String(page), pageSize: "100" },
        }),
      );
      const found = rows.find(match);
      if (found !== undefined) {
        return found;
      }
      if (rows.length < 100) {
        return undefined;
      }
    }
    return undefined;
  }

  private async branchId(): Promise<number | undefined> {
    const rows = rowsOf(await this.http.request("GET", endpoints.branches));
    const id = rows[0] === undefined ? undefined : pickString(rows[0], ["id"]);
    return id === undefined ? undefined : numericId(id);
  }

  private async accountId(detail: "income" | "cash"): Promise<number> {
    const accounts = rowsOf(
      await this.http.request("GET", endpoints.accounts, {
        query: { pageSize: "200" },
      }),
    );
    const match = accounts.find((account) => {
      const type = pickString(account, ["account_type", "accountType"]);
      return type === detail;
    });
    const id = match === undefined ? undefined : pickString(match, ["id"]);
    if (id === undefined) {
      throw new LedgerError("NOT_FOUND", `No ${detail} account exists`);
    }
    return numericId(id);
  }

  private async taxRateById(id: string): Promise<TaxRate> {
    const rate = (await this.listTaxRates()).find((item) => item.id === id);
    if (rate === undefined) {
      throw new LedgerError("NOT_FOUND", "Tax rate not found");
    }
    return rate;
  }

  private async ensureVendor(name: string, currency: string): Promise<number> {
    const existing = await this.findInList(endpoints.vendors, (vendor) => {
      return pickString(vendor, ["display_name", "displayName"]) === name;
    });
    const existingId =
      existing === undefined ? undefined : pickString(existing, ["id"]);
    if (existingId !== undefined) {
      return numericId(existingId);
    }
    const created = await this.http.request("POST", endpoints.vendors, {
      body: { displayName: name, currencyCode: currency },
    });
    if (!isRecord(created)) {
      throw new LedgerError("INVALID", "Vendor response was empty");
    }
    const id = pickString(created, ["id"]);
    if (id === undefined) {
      throw new LedgerError("INVALID", "Vendor response had no id");
    }
    return numericId(id);
  }
}

function pathOf(name: "saleInvoice" | "deliver" | "mail"): keyof paths {
  switch (name) {
    case "saleInvoice":
      return "/api/sale-invoices/{id}";
    case "deliver":
      return "/api/sale-invoices/{id}/deliver";
    case "mail":
      return "/api/sale-invoices/{id}/mail";
    default: {
      const unexpected: never = name;
      throw new LedgerError("INVALID", String(unexpected));
    }
  }
}

function toAccount(row: Record<string, unknown>): Account {
  const root = pickString(row, [
    "account_root_type",
    "accountRootType",
    "type",
  ]);
  const detail = pickString(row, ["account_type", "accountType"]);
  return {
    id: requiredId(row),
    name: pickString(row, ["name"]) ?? "",
    code: pickString(row, ["code"]) ?? "",
    type: asAccountType(root ?? detail ?? "asset"),
    currency: pickString(row, ["currency_code", "currencyCode"]) ?? "",
    ...(detail !== undefined ? { detailType: detail } : {}),
  };
}

function toTaxRate(
  row: Record<string, unknown>,
  direction: TaxDirection,
): TaxRate {
  const percent = pickNumber(row, ["rate"]) ?? 0;
  return {
    id: requiredId(row),
    name: pickString(row, ["name"]) ?? "",
    code: pickString(row, ["code"]) ?? "",
    rateBp: percentToRateBp(percent),
    direction,
  };
}

function toCustomer(row: Record<string, unknown>): Customer {
  const email = pickString(row, ["email"]);
  return {
    id: requiredId(row),
    name: pickString(row, ["display_name", "displayName"]) ?? "",
    email: email ?? null,
  };
}

function toInvoice(row: Record<string, unknown>): Invoice {
  const entries = Array.isArray(row.entries)
    ? row.entries.filter(isRecord)
    : [];
  const net = pickNumber(row, ["subtotal_exluding_tax", "subtotal"]) ?? 0;
  const tax =
    pickNumber(row, ["tax_amount_withheld", "taxAmountWithheld"]) ?? 0;
  const total = pickNumber(row, ["total"]) ?? net + tax;
  return {
    id: requiredId(row),
    reference: pickString(row, ["reference_no", "referenceNo"]) ?? "",
    customerId: pickString(row, ["customer_id", "customerId"]) ?? "",
    invoiceDate: dateOnly(
      pickString(row, ["invoice_date", "invoiceDate"]) ?? "",
    ),
    dueDate: dateOnly(pickString(row, ["due_date", "dueDate"]) ?? ""),
    currency: pickString(row, ["currency_code", "currencyCode"]) ?? "",
    inclusive: Boolean(pick(row, ["is_inclusive_tax", "isInclusiveTax"])),
    netMinor: majorToMinor(net),
    taxMinor: majorToMinor(tax),
    totalMinor: majorToMinor(total),
    entries: entries.map((entry) => ({
      description: pickString(entry, ["description"]) ?? "",
      quantity: BigInt(Math.trunc(pickNumber(entry, ["quantity"]) ?? 1)),
      unitMinor: majorToMinor(pickNumber(entry, ["rate"]) ?? 0),
      taxRateId: pickString(entry, ["tax_rate_id", "taxRateId"]) ?? "",
      netMinor: majorToMinor(
        pickNumber(entry, ["subtotal_excluding_tax", "amount"]) ?? 0,
      ),
      taxMinor: majorToMinor(
        pickNumber(entry, ["tax_amount", "taxAmount"]) ?? 0,
      ),
      totalMinor: majorToMinor(
        pickNumber(entry, ["subtotal_inclusing_tax", "subtotal"]) ?? 0,
      ),
    })),
    sent: Boolean(pick(row, ["is_delivered", "delivered_at", "deliveredAt"])),
  };
}

function toSummary(row: Record<string, unknown>): InvoiceSummary {
  const invoice = toInvoice(row);
  return {
    id: invoice.id,
    reference: invoice.reference,
    customerId: invoice.customerId,
    invoiceDate: invoice.invoiceDate,
    currency: invoice.currency,
    totalMinor: invoice.totalMinor,
  };
}

function toPayment(row: Record<string, unknown>, invoiceId: string): Payment {
  const entries = Array.isArray(row.entries)
    ? row.entries.filter(isRecord)
    : [];
  const first = entries[0];
  return {
    id: requiredId(row),
    reference: pickString(row, ["reference_no", "referenceNo"]) ?? "",
    customerId: pickString(row, ["customer_id", "customerId"]) ?? "",
    invoiceId:
      invoiceId ||
      (first === undefined
        ? ""
        : (pickString(first, ["invoice_id", "invoiceId"]) ?? "")),
    date: dateOnly(pickString(row, ["payment_date", "paymentDate"]) ?? ""),
    amountMinor: majorToMinor(pickNumber(row, ["amount"]) ?? 0),
    currency: pickString(row, ["currency_code", "currencyCode"]) ?? "",
  };
}

function toExpense(
  row: Record<string, unknown>,
  netMinor: bigint,
  taxMinor: bigint,
): Expense {
  const total = pickNumber(row, ["total_amount", "totalAmount"]);
  return {
    id: requiredId(row),
    reference: pickString(row, ["reference_no", "referenceNo"]) ?? "",
    payee: pickString(row, ["description"]) ?? "",
    date: dateOnly(pickString(row, ["payment_date", "paymentDate"]) ?? ""),
    currency: pickString(row, ["currency_code", "currencyCode"]) ?? "",
    netMinor,
    taxMinor,
    totalMinor: total === undefined ? netMinor + taxMinor : majorToMinor(total),
  };
}

function toBankLine(
  row: Record<string, unknown>,
  bankAccountId: string,
): BankLine {
  return {
    id: requiredId(row),
    bankAccountId,
    date: dateOnly(pickString(row, ["date"]) ?? ""),
    amountMinor: majorToMinor(pickNumber(row, ["amount"]) ?? 0),
    description: pickString(row, ["description"]) ?? "",
    status: "uncategorised",
    accountId: null,
    taxRateId: null,
    matched: null,
  };
}

function collectRows(value: unknown): ReportRow[] {
  const rows: ReportRow[] = [];
  walk(value, rows);
  return rows;
}

function walk(value: unknown, rows: ReportRow[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      walk(item, rows);
    }
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  const label = pickString(value, ["name", "tax_name", "taxName"]);
  const amountRecord = [value.total, value.tax_amount, value.taxAmount].find(
    isRecord,
  );
  const amount =
    amountRecord === undefined
      ? undefined
      : pickNumber(amountRecord, ["amount"]);
  if (label !== undefined && amount !== undefined) {
    rows.push({ label, amountMinor: majorToMinor(amount) });
  }
  for (const key of ["children", "tax_rates", "data"] as const) {
    if (value[key] !== undefined) {
      walk(value[key], rows);
    }
  }
}

function table(
  title: string,
  currency: string,
  rows: readonly ReportRow[],
): ReportTable {
  return { title, currency, rows };
}

function required(value: string, label: string): string {
  const text = value.trim();
  if (text.length === 0) {
    throw new LedgerError("INVALID", `${label} is required`);
  }
  return text;
}

function requiredId(row: Record<string, unknown>): string {
  const id = pickString(row, ["id"]);
  if (id === undefined) {
    throw new LedgerError("INVALID", "Ledger response had no id");
  }
  return id;
}

function numericId(id: string): number {
  const value = Number(id);
  if (!Number.isInteger(value)) {
    throw new LedgerError("INVALID", "Ledger id must be an integer");
  }
  return value;
}

function dateOnly(value: string): string {
  return value.slice(0, 10);
}

function asAccountType(value: string): AccountType {
  switch (value) {
    case "asset":
    case "liability":
    case "equity":
    case "income":
    case "expense":
      return value;
    default:
      throw new LedgerError("INVALID", `Unknown account type ${value}`);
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

function defaultDetail(type: AccountType): string {
  switch (type) {
    case "asset":
      return "other-current-asset";
    case "liability":
      return "other-current-liability";
    case "equity":
      return "equity";
    case "income":
      return "income";
    case "expense":
      return "expense";
    default: {
      const unexpected: never = type;
      throw new LedgerError(
        "INVALID",
        `Unknown account type ${String(unexpected)}`,
      );
    }
  }
}
