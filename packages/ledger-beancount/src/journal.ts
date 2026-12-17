import { LedgerError } from "@tallyhand/ledger";
import type { AccountType, TaxDirection } from "@tallyhand/ledger";

/** One plain-text book. Amounts in the model stay integer minor units. */
export type Journal = {
  title: string;
  currency: string;
  accounts: AccountRecord[];
  taxes: TaxRecord[];
  customers: CustomerRecord[];
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
};

export type AccountRecord = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  currency: string;
  detailType?: string;
};

export type TaxRecord = {
  id: string;
  code: string;
  name: string;
  rateBp: number;
  direction: TaxDirection;
};

export type CustomerRecord = {
  id: string;
  reference: string;
  name: string;
  email: string | null;
};

export type InvoiceLineRecord = {
  description: string;
  quantity: bigint;
  unitMinor: bigint;
  taxRateId: string;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
};

export type InvoiceRecord = {
  id: string;
  reference: string;
  customerId: string;
  payee: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  inclusive: boolean;
  sent: boolean;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  lines: InvoiceLineRecord[];
};

export type PaymentRecord = {
  id: string;
  reference: string;
  customerId: string;
  invoiceId: string;
  payee: string;
  date: string;
  amountMinor: bigint;
  currency: string;
};

export type ExpenseLineRecord = {
  accountId: string;
  description: string;
  taxRateId: string;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
};

export type ExpenseRecord = {
  id: string;
  reference: string;
  payee: string;
  date: string;
  currency: string;
  inclusive: boolean;
  netMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  lines: ExpenseLineRecord[];
};

type Posting = {
  account: string;
  amountMinor: bigint;
};

const BANK = "Assets:Bank";
const RECEIVABLE = "Assets:Receivable";
const INCOME = "Income:Sales";

/** Renders the book as plain text this package can read back. */
export function renderJournal(journal: Journal): string {
  const opens = new Set<string>([BANK, RECEIVABLE, INCOME]);
  for (const account of journal.accounts) {
    opens.add(accountName(account));
  }
  for (const tax of journal.taxes) {
    opens.add(taxAccount(tax));
  }
  const openOn = earliestDate(journal);
  const blocks = [
    `option "title" ${quote(journal.title)}`,
    `option "operating_currency" ${quote(journal.currency)}`,
    ...[...opens]
      .sort()
      .map((account) => `${openOn} open ${account} ${journal.currency}`),
    ...journal.accounts.map(renderAccount),
    ...journal.taxes.map(renderTax),
    ...journal.customers.map(renderCustomer),
    ...transactions(journal),
  ];
  return `${blocks.join("\n\n")}\n`;
}

/** Reads a file this package wrote. Other text is rejected. */
export function parseJournal(text: string): Journal {
  const journal: Journal = {
    title: "",
    currency: "",
    accounts: [],
    taxes: [],
    customers: [],
    invoices: [],
    payments: [],
    expenses: [],
  };
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  const postings = new Map<string, Posting[]>();
  for (const block of blocks) {
    readBlock(journal, postings, block);
  }
  if (journal.title.length === 0 || journal.currency.length === 0) {
    throw new LedgerError(
      "INVALID",
      "The ledger file has no title or currency",
    );
  }
  verify(journal, postings);
  return journal;
}

function readBlock(
  journal: Journal,
  postings: Map<string, Posting[]>,
  block: string,
): void {
  const lines = block.split("\n");
  const header = lines[0] ?? "";
  const meta = readMeta(lines.slice(1));
  if (header.startsWith("option ")) {
    readOption(journal, header);
    return;
  }
  if (/^\d{4}-\d{2}-\d{2} open /.test(header)) {
    return;
  }
  const custom = splitCustomHeader(header);
  if (custom !== null) {
    const id = custom.id;
    const kind = custom.kind;
    switch (kind) {
      case "tallyhand-account":
        journal.accounts.push(accountFrom(id, meta));
        return;
      case "tallyhand-tax":
        journal.taxes.push(taxFrom(id, meta));
        return;
      case "tallyhand-customer":
        journal.customers.push(customerFrom(id, meta));
        return;
      default: {
        const unexpected: never = kind;
        throw new LedgerError(
          "INVALID",
          `Unknown record ${String(unexpected)}`,
        );
      }
    }
  }
  const txn = splitTxnHeader(header);
  if (txn === null) {
    throw new LedgerError(
      "INVALID",
      "The ledger file has an unknown directive",
    );
  }
  const kind = requiredMeta(meta.values, "th-kind");
  switch (kind) {
    case "invoice": {
      const invoice = invoiceFrom(txn.date, txn.payee, meta.values);
      journal.invoices.push(invoice);
      postings.set(invoice.id, meta.postings);
      return;
    }
    case "payment": {
      const payment = paymentFrom(txn.date, txn.payee, meta.values);
      journal.payments.push(payment);
      postings.set(payment.id, meta.postings);
      return;
    }
    case "expense": {
      const expense = expenseFrom(txn.date, txn.payee, meta.values);
      journal.expenses.push(expense);
      postings.set(expense.id, meta.postings);
      return;
    }
    default:
      throw new LedgerError(
        "INVALID",
        "The ledger file has an unknown transaction",
      );
  }
}

function verify(journal: Journal, postings: Map<string, Posting[]>): void {
  for (const invoice of journal.invoices) {
    expectPostings(
      invoicePostings(journal, invoice),
      remembered(postings, invoice.id),
    );
  }
  for (const payment of journal.payments) {
    expectPostings(
      paymentPostings(journal, payment),
      remembered(postings, payment.id),
    );
  }
  for (const expense of journal.expenses) {
    expectPostings(
      expensePostings(journal, expense),
      remembered(postings, expense.id),
    );
  }
}

function remembered(postings: Map<string, Posting[]>, id: string): Posting[] {
  return postings.get(id) ?? [];
}

function expectPostings(expected: Posting[], actual: Posting[]): void {
  const left = canonical(expected);
  const right = canonical(actual);
  if (left.length !== right.length) {
    throw new LedgerError(
      "INVALID",
      "File postings do not match the recorded amounts",
    );
  }
  for (let index = 0; index < left.length; index += 1) {
    if (
      left[index]?.account !== right[index]?.account ||
      left[index]?.amountMinor !== right[index]?.amountMinor
    ) {
      throw new LedgerError(
        "INVALID",
        "File postings do not match the recorded amounts",
      );
    }
  }
}

function canonical(postings: Posting[]): Posting[] {
  return combine(postings.filter((posting) => posting.amountMinor !== 0n)).sort(
    (left, right) => (left.account < right.account ? -1 : 1),
  );
}

/** Postings for one invoice. The caller checks that they sum to zero. */
export function invoicePostings(
  journal: Journal,
  invoice: InvoiceRecord,
): Posting[] {
  const postings: Posting[] = [
    { account: RECEIVABLE, amountMinor: invoice.totalMinor },
    { account: INCOME, amountMinor: -invoice.netMinor },
  ];
  for (const line of invoice.lines) {
    const tax = requireTax(journal, line.taxRateId);
    postings.push({
      account: taxAccount(tax),
      amountMinor: -line.taxMinor,
    });
  }
  return combine(postings);
}

/** Postings for one payment. */
export function paymentPostings(
  journal: Journal,
  payment: PaymentRecord,
): Posting[] {
  void journal;
  return [
    { account: BANK, amountMinor: payment.amountMinor },
    { account: RECEIVABLE, amountMinor: -payment.amountMinor },
  ];
}

/** Postings for one expense. */
export function expensePostings(
  journal: Journal,
  expense: ExpenseRecord,
): Posting[] {
  const postings: Posting[] = [
    { account: BANK, amountMinor: -expense.totalMinor },
  ];
  for (const line of expense.lines) {
    const account = requireAccount(journal, line.accountId);
    const tax = requireTax(journal, line.taxRateId);
    postings.push(
      { account: accountName(account), amountMinor: line.netMinor },
      { account: taxAccount(tax), amountMinor: line.taxMinor },
    );
  }
  return combine(postings);
}

function transactions(journal: Journal): string[] {
  const rendered: { sort: string; text: string }[] = [];
  for (const invoice of journal.invoices) {
    rendered.push({
      sort: `${invoice.invoiceDate}\u0000invoice\u0000${invoice.reference}`,
      text: renderTxn(
        invoice.invoiceDate,
        invoice.payee,
        invoice.reference,
        {
          "th-kind": "invoice",
          "th-id": invoice.id,
          "th-ref": invoice.reference,
          "th-customer": invoice.customerId,
          "th-due": invoice.dueDate,
          "th-inclusive": invoice.inclusive ? "true" : "false",
          "th-sent": invoice.sent ? "true" : "false",
          "th-currency": invoice.currency,
          "th-net": invoice.netMinor.toString(),
          "th-tax": invoice.taxMinor.toString(),
          "th-total": invoice.totalMinor.toString(),
          "th-lines": JSON.stringify(invoice.lines.map(invoiceLineJson)),
        },
        invoicePostings(journal, invoice),
        journal.currency,
      ),
    });
  }
  for (const payment of journal.payments) {
    rendered.push({
      sort: `${payment.date}\u0000payment\u0000${payment.reference}`,
      text: renderTxn(
        payment.date,
        payment.payee,
        payment.reference,
        {
          "th-kind": "payment",
          "th-id": payment.id,
          "th-ref": payment.reference,
          "th-customer": payment.customerId,
          "th-invoice": payment.invoiceId,
          "th-currency": payment.currency,
          "th-amount": payment.amountMinor.toString(),
        },
        paymentPostings(journal, payment),
        journal.currency,
      ),
    });
  }
  for (const expense of journal.expenses) {
    rendered.push({
      sort: `${expense.date}\u0000expense\u0000${expense.reference}`,
      text: renderTxn(
        expense.date,
        expense.payee,
        expense.reference,
        {
          "th-kind": "expense",
          "th-id": expense.id,
          "th-ref": expense.reference,
          "th-inclusive": expense.inclusive ? "true" : "false",
          "th-currency": expense.currency,
          "th-net": expense.netMinor.toString(),
          "th-tax": expense.taxMinor.toString(),
          "th-total": expense.totalMinor.toString(),
          "th-lines": JSON.stringify(expense.lines.map(expenseLineJson)),
        },
        expensePostings(journal, expense),
        journal.currency,
      ),
    });
  }
  rendered.sort((left, right) => (left.sort < right.sort ? -1 : 1));
  return rendered.map((item) => item.text);
}

function renderTxn(
  date: string,
  payee: string,
  narration: string,
  meta: Record<string, string>,
  postings: Posting[],
  currency: string,
): string {
  const lines = [`${date} * ${quote(payee)} ${quote(narration)}`];
  for (const [key, value] of Object.entries(meta)) {
    lines.push(`  ${key}: ${quote(value)}`);
  }
  const visible = combine(postings).filter(
    (posting) => posting.amountMinor !== 0n,
  );
  const rows = visible.length > 0 ? visible : combine(postings).slice(0, 2);
  for (const posting of rows) {
    lines.push(
      `  ${posting.account}  ${minorToText(posting.amountMinor)} ${currency}`,
    );
  }
  return lines.join("\n");
}

function renderAccount(account: AccountRecord): string {
  const meta: Record<string, string> = {
    code: account.code,
    name: account.name,
    type: account.type,
    currency: account.currency,
  };
  if (account.detailType !== undefined) {
    meta.detail = account.detailType;
  }
  return renderCustom("tallyhand-account", account.id, meta);
}

function renderTax(tax: TaxRecord): string {
  return renderCustom("tallyhand-tax", tax.id, {
    code: tax.code,
    name: tax.name,
    "rate-bp": String(tax.rateBp),
    direction: tax.direction,
  });
}

function renderCustomer(customer: CustomerRecord): string {
  return renderCustom("tallyhand-customer", customer.id, {
    ref: customer.reference,
    name: customer.name,
    email: customer.email ?? "",
  });
}

function renderCustom(
  kind: string,
  id: string,
  meta: Record<string, string>,
): string {
  const lines = [`1970-01-01 custom "${kind}" ${quote(id)}`];
  for (const [key, value] of Object.entries(meta)) {
    lines.push(`  ${key}: ${quote(value)}`);
  }
  return lines.join("\n");
}

function invoiceFrom(
  date: string,
  payee: string,
  meta: Map<string, string>,
): InvoiceRecord {
  const lines = parseInvoiceLines(requiredMeta(meta, "th-lines"));
  return {
    id: requiredMeta(meta, "th-id"),
    reference: requiredMeta(meta, "th-ref"),
    customerId: requiredMeta(meta, "th-customer"),
    payee,
    invoiceDate: date,
    dueDate: requiredMeta(meta, "th-due"),
    currency: requiredMeta(meta, "th-currency"),
    inclusive: requiredMeta(meta, "th-inclusive") === "true",
    sent: requiredMeta(meta, "th-sent") === "true",
    netMinor: BigInt(requiredMeta(meta, "th-net")),
    taxMinor: BigInt(requiredMeta(meta, "th-tax")),
    totalMinor: BigInt(requiredMeta(meta, "th-total")),
    lines,
  };
}

function paymentFrom(
  date: string,
  payee: string,
  meta: Map<string, string>,
): PaymentRecord {
  return {
    id: requiredMeta(meta, "th-id"),
    reference: requiredMeta(meta, "th-ref"),
    customerId: requiredMeta(meta, "th-customer"),
    invoiceId: requiredMeta(meta, "th-invoice"),
    payee,
    date,
    amountMinor: BigInt(requiredMeta(meta, "th-amount")),
    currency: requiredMeta(meta, "th-currency"),
  };
}

function expenseFrom(
  date: string,
  payee: string,
  meta: Map<string, string>,
): ExpenseRecord {
  return {
    id: requiredMeta(meta, "th-id"),
    reference: requiredMeta(meta, "th-ref"),
    payee,
    date,
    currency: requiredMeta(meta, "th-currency"),
    inclusive: requiredMeta(meta, "th-inclusive") === "true",
    netMinor: BigInt(requiredMeta(meta, "th-net")),
    taxMinor: BigInt(requiredMeta(meta, "th-tax")),
    totalMinor: BigInt(requiredMeta(meta, "th-total")),
    lines: parseExpenseLines(requiredMeta(meta, "th-lines")),
  };
}

function accountFrom(id: string, meta: Meta): AccountRecord {
  const detail = meta.values.get("detail");
  return {
    id,
    code: requiredMeta(meta.values, "code"),
    name: requiredMeta(meta.values, "name"),
    type: accountType(requiredMeta(meta.values, "type")),
    currency: requiredMeta(meta.values, "currency"),
    ...(detail !== undefined && detail.length > 0
      ? { detailType: detail }
      : {}),
  };
}

function taxFrom(id: string, meta: Meta): TaxRecord {
  return {
    id,
    code: requiredMeta(meta.values, "code"),
    name: requiredMeta(meta.values, "name"),
    rateBp: Number(requiredMeta(meta.values, "rate-bp")),
    direction: direction(requiredMeta(meta.values, "direction")),
  };
}

function customerFrom(id: string, meta: Meta): CustomerRecord {
  const email = requiredMeta(meta.values, "email");
  return {
    id,
    reference: requiredMeta(meta.values, "ref"),
    name: requiredMeta(meta.values, "name"),
    email: email.length > 0 ? email : null,
  };
}

function accountType(value: string): AccountType {
  switch (value) {
    case "asset":
    case "liability":
    case "equity":
    case "income":
    case "expense":
      return value;
    default:
      throw new LedgerError(
        "INVALID",
        "The ledger file has an unknown account type",
      );
  }
}

function direction(value: string): TaxDirection {
  switch (value) {
    case "output":
    case "input":
      return value;
    default:
      throw new LedgerError(
        "INVALID",
        "The ledger file has an unknown tax direction",
      );
  }
}

type Meta = {
  values: Map<string, string>;
  postings: Posting[];
};

function readMeta(lines: string[]): Meta {
  const values = new Map<string, string>();
  const postings: Posting[] = [];
  for (const line of lines) {
    const posting = line.match(/^ {2}(\S+) +(-?\d+\.\d{2}) ([A-Z]{3})$/);
    if (posting !== null) {
      postings.push({
        account: posting[1] ?? "",
        amountMinor: textToMinor(posting[2] ?? ""),
      });
      continue;
    }
    const meta = line.match(/^ {2}([A-Za-z0-9-]+): (".*")$/);
    if (meta === null) {
      throw new LedgerError(
        "INVALID",
        "The ledger file has a line that is not metadata",
      );
    }
    values.set(meta[1] ?? "", unquote(meta[2] ?? ""));
  }
  return { values, postings };
}

function readOption(journal: Journal, header: string): void {
  const match = header.match(/^option "(title|operating_currency)" (".*")$/);
  if (match === null) {
    throw new LedgerError("INVALID", "The ledger file has an unknown option");
  }
  if (match[1] !== "title" && match[1] !== "operating_currency") {
    throw new LedgerError("INVALID", "The ledger file has an unknown option");
  }
  const name = match[1];
  const value = unquote(match[2] ?? "");
  switch (name) {
    case "title":
      journal.title = value;
      return;
    case "operating_currency":
      journal.currency = value;
      return;
    default: {
      const unexpected: never = name;
      throw new LedgerError("INVALID", `Unknown option ${String(unexpected)}`);
    }
  }
}

function splitCustomHeader(header: string): {
  kind: "tallyhand-account" | "tallyhand-tax" | "tallyhand-customer";
  id: string;
} | null {
  const match = header.match(
    /^(\d{4}-\d{2}-\d{2}) custom "(tallyhand-account|tallyhand-tax|tallyhand-customer)" /,
  );
  if (match === null) {
    return null;
  }
  const rest = header.slice(match[0].length);
  const id = takeQuoted(rest);
  if (id === null || rest.slice(id.consumed).trim().length !== 0) {
    throw new LedgerError(
      "INVALID",
      "The ledger file has a bad custom directive",
    );
  }
  const kind = match[2];
  switch (kind) {
    case "tallyhand-account":
    case "tallyhand-tax":
    case "tallyhand-customer":
      return { kind, id: id.value };
    default:
      return null;
  }
}

function splitTxnHeader(
  header: string,
): { date: string; payee: string; narration: string } | null {
  const match = header.match(/^(\d{4}-\d{2}-\d{2}) \* /);
  if (match === null) {
    return null;
  }
  let rest = header.slice(match[0].length);
  const payee = takeQuoted(rest);
  if (payee === null) {
    return null;
  }
  rest = rest.slice(payee.consumed).trimStart();
  const narration = takeQuoted(rest);
  if (
    narration === null ||
    rest.slice(narration.consumed).trim().length !== 0
  ) {
    return null;
  }
  return {
    date: match[1] ?? "",
    payee: payee.value,
    narration: narration.value,
  };
}

function takeQuoted(value: string): { value: string; consumed: number } | null {
  if (!value.startsWith('"')) {
    return null;
  }
  let text = "";
  for (let index = 1; index < value.length; index += 1) {
    const char = value[index];
    if (char === "\\") {
      index += 1;
      text += value[index] ?? "";
      continue;
    }
    if (char === '"') {
      return { value: text, consumed: index + 1 };
    }
    text += char ?? "";
  }
  return null;
}

function quote(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function unquote(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) {
    throw new LedgerError("INVALID", "The ledger file has a bad quoted value");
  }
  let text = "";
  for (let index = 1; index < value.length - 1; index += 1) {
    const char = value[index];
    if (char === "\\") {
      index += 1;
      text += value[index] ?? "";
      continue;
    }
    text += char ?? "";
  }
  return text;
}

function requiredMeta(meta: Map<string, string>, key: string): string {
  const value = meta.get(key);
  if (value === undefined) {
    throw new LedgerError("INVALID", "The ledger file is missing a field");
  }
  return value;
}

function invoiceLineJson(line: InvoiceLineRecord): Record<string, string> {
  return {
    description: line.description,
    quantity: line.quantity.toString(),
    unitMinor: line.unitMinor.toString(),
    taxRateId: line.taxRateId,
    netMinor: line.netMinor.toString(),
    taxMinor: line.taxMinor.toString(),
    totalMinor: line.totalMinor.toString(),
  };
}

function expenseLineJson(line: ExpenseLineRecord): Record<string, string> {
  return {
    accountId: line.accountId,
    description: line.description,
    taxRateId: line.taxRateId,
    netMinor: line.netMinor.toString(),
    taxMinor: line.taxMinor.toString(),
    totalMinor: line.totalMinor.toString(),
  };
}

function parseInvoiceLines(text: string): InvoiceLineRecord[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new LedgerError("INVALID", "The ledger file has bad invoice lines");
  }
  return parsed.map((item) => {
    if (item === null || typeof item !== "object") {
      throw new LedgerError("INVALID", "The ledger file has bad invoice lines");
    }
    const row = item as Record<string, unknown>;
    return {
      description: stringField(row, "description"),
      quantity: BigInt(stringField(row, "quantity")),
      unitMinor: BigInt(stringField(row, "unitMinor")),
      taxRateId: stringField(row, "taxRateId"),
      netMinor: BigInt(stringField(row, "netMinor")),
      taxMinor: BigInt(stringField(row, "taxMinor")),
      totalMinor: BigInt(stringField(row, "totalMinor")),
    };
  });
}

function parseExpenseLines(text: string): ExpenseLineRecord[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new LedgerError("INVALID", "The ledger file has bad expense lines");
  }
  return parsed.map((item) => {
    if (item === null || typeof item !== "object") {
      throw new LedgerError("INVALID", "The ledger file has bad expense lines");
    }
    const row = item as Record<string, unknown>;
    return {
      accountId: stringField(row, "accountId"),
      description: stringField(row, "description"),
      taxRateId: stringField(row, "taxRateId"),
      netMinor: BigInt(stringField(row, "netMinor")),
      taxMinor: BigInt(stringField(row, "taxMinor")),
      totalMinor: BigInt(stringField(row, "totalMinor")),
    };
  });
}

function stringField(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== "string") {
    throw new LedgerError("INVALID", "The ledger file has a bad line");
  }
  return value;
}

function requireAccount(journal: Journal, id: string): AccountRecord {
  const account = journal.accounts.find((item) => item.id === id);
  if (account === undefined) {
    throw new LedgerError("INVALID", "The ledger file names a missing account");
  }
  return account;
}

function requireTax(journal: Journal, id: string): TaxRecord {
  const tax = journal.taxes.find((item) => item.id === id);
  if (tax === undefined) {
    throw new LedgerError(
      "INVALID",
      "The ledger file names a missing tax rate",
    );
  }
  return tax;
}

function accountName(account: AccountRecord): string {
  return `${accountRoot(account.type)}:Code:${token(account.code)}`;
}

function taxAccount(tax: TaxRecord): string {
  const root =
    tax.direction === "output" ? "Liabilities:OutputTax" : "Assets:InputTax";
  return `${root}:${token(tax.code)}`;
}

function accountRoot(type: AccountType): string {
  switch (type) {
    case "asset":
      return "Assets";
    case "liability":
      return "Liabilities";
    case "equity":
      return "Equity";
    case "income":
      return "Income";
    case "expense":
      return "Expenses";
    default: {
      const unexpected: never = type;
      throw new LedgerError(
        "INVALID",
        `Unknown account type ${String(unexpected)}`,
      );
    }
  }
}

function token(code: string): string {
  const cleaned = code.replace(/[^A-Za-z0-9]/g, "");
  if (cleaned.length === 0) {
    throw new LedgerError("INVALID", "A code needs a letter or digit");
  }
  const first = cleaned[0] ?? "";
  if (/[A-Z]/.test(first)) {
    return cleaned;
  }
  if (/[a-z]/.test(first)) {
    return `${first.toUpperCase()}${cleaned.slice(1)}`;
  }
  return `A${cleaned}`;
}

function earliestDate(journal: Journal): string {
  const dates = [
    ...journal.invoices.map((invoice) => invoice.invoiceDate),
    ...journal.payments.map((payment) => payment.date),
    ...journal.expenses.map((expense) => expense.date),
  ].sort();
  return dates[0] ?? "1970-01-01";
}

function combine(postings: Posting[]): Posting[] {
  const amounts = new Map<string, bigint>();
  const order: string[] = [];
  for (const posting of postings) {
    if (!amounts.has(posting.account)) {
      order.push(posting.account);
    }
    amounts.set(
      posting.account,
      (amounts.get(posting.account) ?? 0n) + posting.amountMinor,
    );
  }
  return order.map((account) => ({
    account,
    amountMinor: amounts.get(account) ?? 0n,
  }));
}

/** Formats minor units as a two-decimal amount. One minor unit is 1/100. */
export function minorToText(minor: bigint): string {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const text = `${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}`;
  return negative ? `-${text}` : text;
}

/** Parses a two-decimal amount back to minor units. */
export function textToMinor(text: string): bigint {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(text);
  if (match === null) {
    throw new LedgerError("INVALID", "An amount is not a 1/100 decimal");
  }
  const minor = BigInt(match[2] ?? "0") * 100n + BigInt(match[3] ?? "0");
  return match[1] === "-" ? -minor : minor;
}
