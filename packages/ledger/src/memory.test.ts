import { beforeEach, describe, expect, it } from "vitest";

import { LedgerError } from "./errors.js";
import { createMemoryLedger } from "./memory.js";
import type { LedgerAdapter } from "./types.js";

const CURRENCY = "XXX";
const PERIOD = { from: "2026-03-01", to: "2026-03-31" };

describe("memory ledger contract", () => {
  let ledger: LedgerAdapter;
  let customerId: string;
  let outputRateId: string;
  let zeroRateId: string;
  let inputRateId: string;
  let expenseAccountId: string;

  beforeEach(async () => {
    ledger = createMemoryLedger({ orgName: "Demo Books", baseCurrency: "xxx" });
    const customer = await ledger.createCustomer(
      { name: "Northwind", email: "north@example.com" },
      "TH-customer-1",
    );
    customerId = customer.id;
    outputRateId = (
      await ledger.ensureTaxRate({
        name: "Output 16",
        code: "OUT-16",
        rateBp: 1600,
        direction: "output",
      })
    ).id;
    zeroRateId = (
      await ledger.ensureTaxRate({
        name: "Output zero",
        code: "OUT-0",
        rateBp: 0,
        direction: "output",
      })
    ).id;
    inputRateId = (
      await ledger.ensureTaxRate({
        name: "Input 16",
        code: "IN-16",
        rateBp: 1600,
        direction: "input",
      })
    ).id;
    expenseAccountId = (
      await ledger.ensureAccount({
        name: "General expense",
        code: "5000",
        type: "expense",
        currency: CURRENCY,
      })
    ).id;
  });

  it("reports the currency it was given", async () => {
    const health = await ledger.health();
    expect(health).toEqual({
      ok: true,
      version: "memory",
      orgName: "Demo Books",
      baseCurrency: CURRENCY,
    });
    expect(ledger.kind).toBe("memory");
  });

  it("keeps accounts and tax rates idempotent without assuming a rate", async () => {
    const again = await ledger.ensureAccount({
      name: "Renamed",
      code: "5000",
      type: "expense",
      currency: CURRENCY,
    });
    expect(again.id).toBe(expenseAccountId);
    const sameRate = await ledger.ensureTaxRate({
      name: "Output 16",
      code: "OUT-16",
      rateBp: 1600,
      direction: "output",
    });
    expect(sameRate.id).toBe(outputRateId);
    await expect(
      ledger.ensureTaxRate({
        name: "Output 16",
        code: "OUT-16",
        rateBp: 2000,
        direction: "output",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const expenses = await ledger.listAccounts({ type: "expense" });
    expect(expenses.map((account) => account.code)).toEqual(["5000"]);
    expect(await ledger.listAccounts({ type: "asset" })).toEqual([]);
    expect((await ledger.listTaxRates()).map((rate) => rate.code)).toEqual([
      "IN-16",
      "OUT-0",
      "OUT-16",
    ]);
  });

  it("finds customers and returns the same customer for the same reference", async () => {
    const again = await ledger.createCustomer(
      { name: "Other" },
      "TH-customer-1",
    );
    expect(again.id).toBe(customerId);
    expect(again.name).toBe("Northwind");
    await ledger.createCustomer({ name: "Southwind" }, "TH-customer-2");
    const found = await ledger.findCustomers("wind", 1);
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("Northwind");
    expect(await ledger.findByReference("customer", "TH-customer-2")).toEqual({
      kind: "customer",
      id: expect.any(String),
    });
    expect(await ledger.findByReference("customer", "missing")).toBeNull();
  });

  it("posts exclusive and inclusive invoices from the supplied rate", async () => {
    const exclusive = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 2n,
            unitMinor: 50_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "TH-inv-1",
    );
    expect(exclusive.netMinor).toBe(100_000n);
    expect(exclusive.taxMinor).toBe(16_000n);
    expect(exclusive.totalMinor).toBe(116_000n);
    expect(typeof exclusive.totalMinor).toBe("bigint");

    const inclusive = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-03",
        dueDate: "2026-03-17",
        currency: CURRENCY,
        inclusive: true,
        entries: [
          {
            description: "Inclusive signs",
            quantity: 1n,
            unitMinor: 116_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "TH-inv-2",
    );
    expect(inclusive.netMinor).toBe(100_000n);
    expect(inclusive.taxMinor).toBe(16_000n);
    expect(inclusive.totalMinor).toBe(116_000n);

    const zero = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-04",
        dueDate: "2026-03-18",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Zero rated",
            quantity: 1n,
            unitMinor: 40_000n,
            taxRateId: zeroRateId,
          },
        ],
      },
      "TH-inv-3",
    );
    expect(zero.taxMinor).toBe(0n);
    expect(zero.totalMinor).toBe(40_000n);

    const replay = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 2n,
            unitMinor: 50_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "TH-inv-1",
    );
    expect(replay.id).toBe(exclusive.id);
    expect(await ledger.listInvoices({ customerId })).toHaveLength(3);
    expect(await ledger.findByReference("invoice", "TH-inv-1")).toEqual({
      kind: "invoice",
      id: exclusive.id,
    });
    expect(await ledger.getInvoice(exclusive.id)).toMatchObject({
      sent: false,
    });
  });

  it("rejects a currency that is not the ledger currency", async () => {
    await expect(
      ledger.createInvoice(
        {
          customerId,
          invoiceDate: "2026-03-02",
          dueDate: "2026-03-16",
          currency: "AAA",
          inclusive: false,
          entries: [
            {
              description: "Signs",
              quantity: 1n,
              unitMinor: 100n,
              taxRateId: outputRateId,
            },
          ],
        },
        "TH-inv-other",
      ),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  it("records a payment and an expense in minor units", async () => {
    const invoice = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 2n,
            unitMinor: 50_000n,
            taxRateId: outputRateId,
          },
        ],
      },
      "TH-inv-1",
    );
    const payment = await ledger.recordPayment(
      {
        customerId,
        invoiceId: invoice.id,
        date: "2026-03-05",
        amountMinor: 50_000n,
        currency: CURRENCY,
      },
      "TH-pay-1",
    );
    expect(payment.amountMinor).toBe(50_000n);
    const samePayment = await ledger.recordPayment(
      {
        customerId,
        invoiceId: invoice.id,
        date: "2026-03-05",
        amountMinor: 50_000n,
        currency: CURRENCY,
      },
      "TH-pay-1",
    );
    expect(samePayment.id).toBe(payment.id);
    await expect(
      ledger.recordPayment(
        {
          customerId,
          invoiceId: invoice.id,
          date: "2026-03-06",
          amountMinor: 70_000n,
          currency: CURRENCY,
        },
        "TH-pay-2",
      ),
    ).rejects.toMatchObject({ code: "INVALID" });

    const expense = await ledger.createExpense(
      {
        payee: "Landlord",
        date: "2026-03-06",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            accountId: expenseAccountId,
            description: "Rent",
            amountMinor: 25_000n,
            taxRateId: inputRateId,
          },
        ],
      },
      "TH-exp-1",
    );
    expect(expense.netMinor).toBe(25_000n);
    expect(expense.taxMinor).toBe(4_000n);
    expect(expense.totalMinor).toBe(29_000n);
    expect(
      (
        await ledger.createExpense(
          {
            payee: "Landlord",
            date: "2026-03-06",
            currency: CURRENCY,
            inclusive: false,
            entries: [
              {
                accountId: expenseAccountId,
                description: "Rent",
                amountMinor: 25_000n,
                taxRateId: inputRateId,
              },
            ],
          },
          "TH-exp-1",
        )
      ).id,
    ).toBe(expense.id);

    const profit = await ledger.profitLoss(PERIOD);
    expect(row(profit.rows, "income")).toBe(100_000n);
    expect(row(profit.rows, "expense")).toBe(25_000n);
    expect(row(profit.rows, "net")).toBe(75_000n);
    expect(profit.currency).toBe(CURRENCY);

    const cash = await ledger.cashFlow(PERIOD);
    expect(row(cash.rows, "in")).toBe(50_000n);
    expect(row(cash.rows, "out")).toBe(29_000n);
    expect(row(cash.rows, "net")).toBe(21_000n);

    const sheet = await ledger.balanceSheet("2026-03-31");
    expect(row(sheet.rows, "receivable")).toBe(66_000n);
    expect(row(sheet.rows, "cash")).toBe(21_000n);

    const aging = await ledger.receivableAging("2026-03-31");
    expect(aging.rows).toEqual([{ label: "TH-inv-1", amountMinor: 66_000n }]);

    const tax = await ledger.salesTaxLiability(PERIOD);
    expect(row(tax.rows, "OUT-16")).toBe(16_000n);
    expect(row(tax.rows, "IN-16")).toBe(-4_000n);
    expect(row(tax.rows, "payable")).toBe(12_000n);
  });

  it("sends an invoice and attaches a file", async () => {
    const invoice = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-03-02",
        dueDate: "2026-03-16",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Signs",
            quantity: 1n,
            unitMinor: 100n,
            taxRateId: zeroRateId,
          },
        ],
      },
      "TH-inv-send",
    );
    await ledger.sendInvoice(invoice.id, { how: "mail" });
    expect((await ledger.getInvoice(invoice.id)).sent).toBe(true);
    await ledger.attachDocument(
      { kind: "invoice", id: invoice.id },
      {
        filename: "slip.bin",
        mime: "application/octet-stream",
        bytes: Uint8Array.of(1, 2),
      },
    );
    await expect(
      ledger.attachDocument(
        { kind: "invoice", id: "missing" },
        {
          filename: "slip.bin",
          mime: "application/octet-stream",
          bytes: Uint8Array.of(1),
        },
      ),
    ).rejects.toBeInstanceOf(LedgerError);
    await expect(ledger.getInvoice("missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("imports integer bank lines, categorises them, and matches one", async () => {
    const bank = await ledger.ensureAccount({
      name: "Bank",
      code: "1000",
      type: "asset",
      currency: CURRENCY,
    });
    const expense = await ledger.createExpense(
      {
        payee: "Bank",
        date: "2026-03-02",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            accountId: expenseAccountId,
            description: "Fee",
            amountMinor: 150n,
            taxRateId: inputRateId,
          },
        ],
      },
      "TH-exp-fee",
    );
    const csv = Buffer.from(
      [
        "date,description,amount_minor",
        "2026-03-01,Deposit,10000",
        "2026-03-02,Bank fee,-150",
        "",
      ].join("\n"),
    );
    expect(await ledger.importBankLines(bank.id, csv)).toEqual({ imported: 2 });
    const open = await ledger.listUncategorised(bank.id);
    expect(open.map((line) => line.amountMinor)).toEqual([10_000n, -150n]);
    const fee = open[1];
    if (fee === undefined) {
      throw new Error("expected a fee line");
    }
    await ledger.categorise([
      { lineId: fee.id, accountId: expenseAccountId, taxRateId: inputRateId },
    ]);
    expect(await ledger.listUncategorised(bank.id)).toHaveLength(1);
    await ledger.match(fee.id, { kind: "expense", id: expense.id });
    await expect(
      ledger.match(fee.id, { kind: "expense", id: expense.id }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const reconciliation = await ledger.createReconciliation({
      bankAccountId: bank.id,
      statementDate: "2026-03-31",
      closingMinor: 9_850n,
    });
    expect(reconciliation.closingMinor).toBe(9_850n);
    await expect(
      ledger.importBankLines(
        bank.id,
        Buffer.from("date,amount\n2026-03-01,1\n"),
      ),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      ledger.importBankLines(
        bank.id,
        Buffer.from(
          "date,description,amount_minor\n2026-03-01,Deposit,10.50\n",
        ),
      ),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  it("refuses writes dated inside a locked period", async () => {
    await ledger.lockPeriod("2026-01-31", "month closed");
    await expect(
      ledger.createInvoice(
        {
          customerId,
          invoiceDate: "2026-01-31",
          dueDate: "2026-02-14",
          currency: CURRENCY,
          inclusive: false,
          entries: [
            {
              description: "Late",
              quantity: 1n,
              unitMinor: 100n,
              taxRateId: zeroRateId,
            },
          ],
        },
        "TH-locked",
      ),
    ).rejects.toMatchObject({ code: "LOCKED" });
    const later = await ledger.createInvoice(
      {
        customerId,
        invoiceDate: "2026-02-01",
        dueDate: "2026-02-15",
        currency: CURRENCY,
        inclusive: false,
        entries: [
          {
            description: "Open",
            quantity: 1n,
            unitMinor: 100n,
            taxRateId: zeroRateId,
          },
        ],
      },
      "TH-open",
    );
    expect(later.totalMinor).toBe(100n);
  });
});

function row(
  rows: readonly { label: string; amountMinor: bigint }[],
  label: string,
): bigint {
  const found = rows.find((item) => item.label === label);
  if (found === undefined) {
    throw new Error(`missing row ${label}`);
  }
  return found.amountMinor;
}
