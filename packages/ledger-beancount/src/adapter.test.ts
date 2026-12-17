import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createBeancountLedger } from "./adapter.js";
import type { LedgerAdapter } from "@tallyhand/ledger";

const CURRENCY = "XXX";
const PERIOD = { from: "2026-03-01", to: "2026-03-31" };
const directories: string[] = [];

afterAll(async () => {
  await Promise.all(
    directories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

async function openLedger(): Promise<{
  directory: string;
  ledger: LedgerAdapter;
}> {
  const directory = await mkdtemp(join(tmpdir(), "tallyhand-beancount-"));
  directories.push(directory);
  return {
    directory,
    ledger: createBeancountLedger({
      directory,
      orgName: "Demo Books",
      baseCurrency: "xxx",
    }),
  };
}

describe("beancount file ledger", () => {
  it("posts an exclusive invoice, keeps it after reopen, and balances the file", async () => {
    const { directory, ledger } = await openLedger();
    const customer = await ledger.createCustomer(
      { name: 'Acme "North"', email: "acme@example.com" },
      "TH-customer-1",
    );
    const output = await ledger.ensureTaxRate({
      name: "Output 15",
      code: "OUT-15",
      rateBp: 1500,
      direction: "output",
    });
    const invoice = await ledger.createInvoice(
      {
        customerId: customer.id,
        invoiceDate: "2026-03-02",
        dueDate: "2026-04-01",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Consulting",
            quantity: 10n,
            unitMinor: 85_000n,
            taxRateId: output.id,
          },
        ],
      },
      "TH-inv-1",
    );
    expect(invoice.netMinor).toBe(850_000n);
    expect(invoice.taxMinor).toBe(127_500n);
    expect(invoice.totalMinor).toBe(977_500n);
    expect(invoice.sent).toBe(false);
    await ledger.sendInvoice(invoice.id, { how: "deliver" });

    const reopened = createBeancountLedger({
      directory,
      orgName: "Demo Books",
      baseCurrency: CURRENCY,
    });
    const again = await reopened.getInvoice(invoice.id);
    expect(again.totalMinor).toBe(977_500n);
    expect(again.sent).toBe(true);
    expect(await reopened.findCustomers("acme", 5)).toEqual([
      { id: customer.id, name: 'Acme "North"', email: "acme@example.com" },
    ]);
    const text = await readFile(join(directory, "books.beancount"), "utf8");
    expect(text).toContain("8500.00 XXX");
    expect(text).toContain("1275.00 XXX");
    expect(text).toContain("9775.00 XXX");
    expect(postingSum(text)).toBe(0n);
    const replay = await reopened.createInvoice(
      {
        customerId: customer.id,
        invoiceDate: "2026-03-02",
        dueDate: "2026-04-01",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Consulting",
            quantity: 10n,
            unitMinor: 85_000n,
            taxRateId: output.id,
          },
        ],
      },
      "TH-inv-1",
    );
    expect(replay.id).toBe(invoice.id);
    const reread = await readFile(join(directory, "books.beancount"), "utf8");
    expect(reread.match(/^\d{4}-\d{2}-\d{2} \*/gm)).toHaveLength(1);
  });

  it("records a payment and an expense, then reports from the file", async () => {
    const { directory, ledger } = await openLedger();
    const customer = await ledger.createCustomer(
      { name: "Northwind" },
      "TH-customer-1",
    );
    const output = await ledger.ensureTaxRate({
      name: "Output 16",
      code: "OUT-16",
      rateBp: 1600,
      direction: "output",
    });
    const input = await ledger.ensureTaxRate({
      name: "Input 16",
      code: "IN-16",
      rateBp: 1600,
      direction: "input",
    });
    const expenseAccount = await ledger.ensureAccount({
      name: "General expense",
      code: "5000",
      type: "expense",
      currency: CURRENCY,
    });
    const invoice = await ledger.createInvoice(
      {
        customerId: customer.id,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 2n,
            unitMinor: 50_000n,
            taxRateId: output.id,
          },
        ],
      },
      "TH-inv-1",
    );
    expect(invoice.totalMinor).toBe(116_000n);
    const payment = await ledger.recordPayment(
      {
        customerId: customer.id,
        invoiceId: invoice.id,
        date: "2026-03-10",
        amountMinor: 116_000n,
        currency: CURRENCY,
      },
      "TH-pay-1",
    );
    expect(payment.amountMinor).toBe(116_000n);
    const expense = await ledger.createExpense(
      {
        payee: "Depot",
        date: "2026-03-05",
        currency: CURRENCY,
        inclusive: true,
        entries: [
          {
            accountId: expenseAccount.id,
            description: "Repairs",
            amountMinor: 11_600n,
            taxRateId: input.id,
          },
        ],
      },
      "TH-exp-1",
    );
    expect(expense.netMinor).toBe(10_000n);
    expect(expense.taxMinor).toBe(1_600n);
    const reopened = createBeancountLedger({
      directory,
      orgName: "Demo Books",
      baseCurrency: CURRENCY,
    });
    expect(await reopened.profitLoss(PERIOD)).toEqual({
      title: "Profit and loss",
      currency: CURRENCY,
      rows: [
        { label: "income", amountMinor: 100_000n },
        { label: "expense", amountMinor: 10_000n },
        { label: "net", amountMinor: 90_000n },
      ],
    });
    expect(await reopened.cashFlow(PERIOD)).toEqual({
      title: "Cash flow",
      currency: CURRENCY,
      rows: [
        { label: "in", amountMinor: 116_000n },
        { label: "out", amountMinor: 11_600n },
        { label: "net", amountMinor: 104_400n },
      ],
    });
    const aging = await reopened.receivableAging("2026-03-31");
    expect(aging.rows).toEqual([]);
    const tax = await reopened.salesTaxLiability(PERIOD);
    expect(tax.rows).toEqual([
      { label: "IN-16", amountMinor: -1_600n },
      { label: "OUT-16", amountMinor: 16_000n },
      { label: "payable", amountMinor: 14_400n },
    ]);
    const sheet = await reopened.balanceSheet("2026-03-31");
    expect(sheet.rows).toEqual([
      { label: "receivable", amountMinor: 0n },
      { label: "cash", amountMinor: 104_400n },
    ]);
    const text = await readFile(join(directory, "books.beancount"), "utf8");
    expect(postingSum(text)).toBe(0n);
  });

  it("leaves bank import, attachments, and period lock unimplemented", async () => {
    const { ledger } = await openLedger();
    await expect(
      ledger.importBankLines(
        "bank",
        Buffer.from("date,description,amount_minor\n"),
      ),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      ledger.attachDocument(
        { kind: "expense", id: "missing" },
        {
          filename: "slip.pdf",
          mime: "application/pdf",
          bytes: new Uint8Array([1]),
        },
      ),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      ledger.lockPeriod("2026-03-31", "filed"),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      ledger.createReconciliation({
        bankAccountId: "bank",
        statementDate: "2026-03-31",
        closingMinor: 0n,
      }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });
});

function postingSum(text: string): bigint {
  let total = 0n;
  for (const match of text.matchAll(/^ +\S+ +(-?\d+\.\d{2}) [A-Z]{3}$/gm)) {
    const amount = match[1] ?? "0.00";
    const negative = amount.startsWith("-");
    const [whole, fraction] = amount.replace("-", "").split(".");
    const minor = BigInt(whole ?? "0") * 100n + BigInt(fraction ?? "0");
    total += negative ? -minor : minor;
  }
  return total;
}
