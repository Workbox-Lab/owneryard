/** Which adapter is answering. Only `memory` is implemented in this package. */
export type LedgerAdapterKind =
  "bigcapital" | "beancount" | "erpnext" | "memory";

/** A document that can be found again by its idempotency reference. */
export type LedgerKind = "customer" | "invoice" | "payment" | "expense";

export type LedgerRef = {
  kind: LedgerKind;
  id: string;
};

export type AccountType =
  "asset" | "liability" | "equity" | "income" | "expense";

export type Account = {
  id: string;
  name: string;
  code: string;
  type: AccountType;
  currency: string;
  /** Ledger-specific account type key, when the ledger has one. */
  detailType?: string;
};

export type AccountSpec = {
  name: string;
  code: string;
  type: AccountType;
  currency: string;
  /** Ledger-specific account type key, when the ledger has one. */
  detailType?: string;
};

export type TaxDirection = "output" | "input";

/** `rateBp` is basis points of the net. 10000 is 100%. The rate is data. */
export type TaxRate = {
  id: string;
  name: string;
  code: string;
  rateBp: number;
  direction: TaxDirection;
};

export type TaxRateSpec = {
  name: string;
  code: string;
  rateBp: number;
  direction: TaxDirection;
};

export type Customer = {
  id: string;
  name: string;
  email: string | null;
};

export type NewCustomer = {
  name: string;
  email?: string | null;
};

export type InvoiceEntry = {
  description: string;
  quantity: bigint;
  unitMinor: bigint;
  taxRateId: string;
};

export type NewInvoice = {
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  inclusive: boolean;
  entries: readonly InvoiceEntry[];
};

export type PostedInvoiceEntry = {
  description: string;
  quantity: bigint;
  unitMinor: bigint;
  taxRateId: string;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
};

export type Invoice = {
  id: string;
  reference: string;
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  inclusive: boolean;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  entries: readonly PostedInvoiceEntry[];
  sent: boolean;
};

export type InvoiceQuery = {
  from?: string;
  to?: string;
  customerId?: string;
};

export type InvoiceSummary = {
  id: string;
  reference: string;
  customerId: string;
  invoiceDate: string;
  currency: string;
  totalMinor: bigint;
};

export type SendSpec = {
  how: "deliver" | "mail";
};

export type NewPayment = {
  customerId: string;
  invoiceId: string;
  date: string;
  amountMinor: bigint;
  currency: string;
};

export type Payment = {
  id: string;
  reference: string;
  customerId: string;
  invoiceId: string;
  date: string;
  amountMinor: bigint;
  currency: string;
};

export type ExpenseEntry = {
  accountId: string;
  description: string;
  amountMinor: bigint;
  taxRateId: string;
  /** Account that receives the tax amount when the ledger has no tax field on the line. */
  taxAccountId?: string;
};

export type NewExpense = {
  payee: string;
  date: string;
  currency: string;
  inclusive: boolean;
  entries: readonly ExpenseEntry[];
};

export type Expense = {
  id: string;
  reference: string;
  payee: string;
  date: string;
  currency: string;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
};

export type FileRef = {
  filename: string;
  mime: string;
  bytes: Uint8Array;
};

export type BankLineStatus = "uncategorised" | "categorised" | "matched";

export type BankLine = {
  id: string;
  bankAccountId: string;
  date: string;
  amountMinor: bigint;
  description: string;
  status: BankLineStatus;
  accountId: string | null;
  taxRateId: string | null;
  matched: LedgerRef | null;
};

export type DateRange = {
  from?: string;
  to?: string;
};

export type Categorisation = {
  lineId: string;
  accountId: string;
  taxRateId: string;
};

export type ReconcileInput = {
  bankAccountId: string;
  statementDate: string;
  closingMinor: bigint;
};

export type Reconciliation = {
  id: string;
  bankAccountId: string;
  statementDate: string;
  closingMinor: bigint;
};

export type ReportQuery = {
  from: string;
  to: string;
};

export type ReportRow = {
  label: string;
  amountMinor: bigint;
};

export type ReportTable = {
  title: string;
  currency: string;
  rows: readonly ReportRow[];
};

export type LedgerAdapter = {
  readonly kind: LedgerAdapterKind;
  health(): Promise<{
    ok: boolean;
    version?: string;
    orgName?: string;
    baseCurrency?: string;
  }>;
  listAccounts(q?: { type?: AccountType }): Promise<Account[]>;
  ensureAccount(spec: AccountSpec): Promise<Account>;
  listTaxRates(): Promise<TaxRate[]>;
  ensureTaxRate(spec: TaxRateSpec): Promise<TaxRate>;
  findCustomers(query: string, limit: number): Promise<Customer[]>;
  createCustomer(input: NewCustomer, ref: string): Promise<Customer>;
  createInvoice(input: NewInvoice, ref: string): Promise<Invoice>;
  getInvoice(id: string): Promise<Invoice>;
  listInvoices(q: InvoiceQuery): Promise<InvoiceSummary[]>;
  sendInvoice(id: string, how: SendSpec): Promise<void>;
  recordPayment(input: NewPayment, ref: string): Promise<Payment>;
  createExpense(input: NewExpense, ref: string): Promise<Expense>;
  attachDocument(target: LedgerRef, file: FileRef): Promise<void>;
  importBankLines(
    bankAccountId: string,
    csv: Buffer,
  ): Promise<{ imported: number }>;
  listUncategorised(bankAccountId: string, q?: DateRange): Promise<BankLine[]>;
  categorise(lines: Categorisation[]): Promise<void>;
  match(lineId: string, target: LedgerRef): Promise<void>;
  createReconciliation(input: ReconcileInput): Promise<Reconciliation>;
  profitLoss(q: ReportQuery): Promise<ReportTable>;
  cashFlow(q: ReportQuery): Promise<ReportTable>;
  balanceSheet(asOf: string): Promise<ReportTable>;
  receivableAging(asOf: string): Promise<ReportTable>;
  salesTaxLiability(q: ReportQuery): Promise<ReportTable>;
  lockPeriod(upTo: string, reason: string): Promise<void>;
  findByReference(kind: LedgerKind, ref: string): Promise<LedgerRef | null>;
};
