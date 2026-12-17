import type {
  CommitRequest,
  CommitResult,
  LedgerCommitter,
} from "@tallyhand/core";
import type { CountryPack } from "@tallyhand/core";
import type { LedgerAdapter } from "@tallyhand/ledger";

import type { StoredSlip } from "./stores.js";

/**
 * Posts an approved invoice, slip expense, or bank import into the ledger.
 * Other kinds stay unposted.
 */
export function invoiceCommitter(
  ledger: LedgerAdapter,
  pack: CountryPack,
  documents: Map<string, StoredSlip>,
): LedgerCommitter {
  return {
    async commit(request: CommitRequest): Promise<CommitResult> {
      switch (request.kind) {
        case "create_invoice":
          return {
            ledgerRef: await commitInvoice(
              ledger,
              pack,
              request.ledgerPayload,
              request.reference,
            ),
          };
        case "record_expense":
          return {
            ledgerRef: await commitExpense(
              ledger,
              pack,
              documents,
              request.ledgerPayload,
              request.reference,
            ),
          };
        case "bank_import":
          return {
            ledgerRef: await commitBankImport(ledger, request.ledgerPayload),
          };
        default:
          throw new Error(`This shell does not post ${request.kind}`);
      }
    },
  };
}

async function commitInvoice(
  ledger: LedgerAdapter,
  pack: CountryPack,
  payload: Record<string, unknown>,
  reference: string,
): Promise<string> {
  const rates = await ledger.listTaxRates();
  const entries = readLines(payload.lines).map((line) => {
    const rate = rates.find((item) => item.code === line.taxCode);
    if (rate === undefined) {
      throw new Error(`Unknown tax code ${line.taxCode}`);
    }
    return {
      description: line.description,
      quantity: BigInt(line.quantity),
      unitMinor: BigInt(line.unitPriceCents),
      taxRateId: rate.id,
    };
  });
  const invoice = await ledger.createInvoice(
    {
      customerId: await customerOf(ledger, payload, reference),
      invoiceDate: requiredString(payload.invoice_date, "invoice_date"),
      dueDate: requiredString(payload.due_date, "due_date"),
      currency: pack.currency,
      inclusive: payload.prices_include_vat === true,
      entries,
    },
    reference,
  );
  return invoice.id;
}

async function commitExpense(
  ledger: LedgerAdapter,
  pack: CountryPack,
  documents: Map<string, StoredSlip>,
  payload: Record<string, unknown>,
  reference: string,
): Promise<string> {
  const line = readExpenseLine(payload.lines);
  const rates = await ledger.listTaxRates();
  const rate = rates.find((item) => item.code === line.taxCode);
  if (rate === undefined) {
    throw new Error(`Unknown tax code ${line.taxCode}`);
  }
  const expense = await ledger.createExpense(
    {
      payee: requiredString(payload.payee, "payee"),
      date: requiredString(payload.date, "date"),
      currency: pack.currency,
      inclusive: false,
      entries: [
        {
          accountId: line.accountId,
          description: line.description,
          amountMinor: BigInt(line.netCents),
          taxRateId: rate.id,
        },
      ],
    },
    reference,
  );
  const documentId = payload.document_id;
  if (typeof documentId === "string") {
    const stored = documents.get(documentId);
    if (stored !== undefined && stored.bytes.byteLength > 0) {
      await ledger.attachDocument(
        { kind: "expense", id: expense.id },
        {
          filename: stored.filename,
          mime: stored.mime,
          bytes: stored.bytes,
        },
      );
    }
  }
  return expense.id;
}

async function commitBankImport(
  ledger: LedgerAdapter,
  payload: Record<string, unknown>,
): Promise<string> {
  const accountId = requiredString(payload.bank_account_id, "bank_account_id");
  const lines = readBankLines(payload.lines).filter((line) => !line.duplicate);
  if (lines.length > 0) {
    const rows = ["date,description,amount_minor"];
    for (const line of lines) {
      if (line.description.includes(",") || line.description.includes("\n")) {
        throw new Error("A statement description cannot contain a comma");
      }
      rows.push(`${line.date},${line.description},${line.amountCents}`);
    }
    await ledger.importBankLines(accountId, Buffer.from(rows.join("\n")));
  }
  return `bank:${accountId}`;
}

async function customerOf(
  ledger: LedgerAdapter,
  payload: Record<string, unknown>,
  reference: string,
): Promise<string> {
  if (
    typeof payload.customer_id === "string" &&
    payload.customer_id.length > 0
  ) {
    return payload.customer_id;
  }
  const created = await ledger.createCustomer(
    { name: "Customer" },
    `${reference}:customer`,
  );
  return created.id;
}

type InvoiceLine = {
  description: string;
  quantity: number;
  unitPriceCents: number;
  taxCode: string;
};

function readLines(value: unknown): InvoiceLine[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Invoice needs a line");
  }
  return value.map((item) => {
    const line = asRecord(item, "Invoice line");
    const quantity = line.quantity;
    const unitPrice = line.unit_price_cents;
    if (
      typeof line.description !== "string" ||
      typeof line.tax_code !== "string" ||
      typeof quantity !== "number" ||
      typeof unitPrice !== "number" ||
      !Number.isSafeInteger(quantity) ||
      !Number.isSafeInteger(unitPrice)
    ) {
      throw new Error("Invoice line is incomplete");
    }
    return {
      description: line.description,
      quantity,
      unitPriceCents: unitPrice,
      taxCode: line.tax_code,
    };
  });
}

type ExpenseLine = {
  accountId: string;
  description: string;
  taxCode: string;
  netCents: number;
};

function readExpenseLine(value: unknown): ExpenseLine {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Expense needs a line");
  }
  const line = asRecord(value[0], "Expense line");
  const net = line.net_cents;
  if (
    typeof line.account_id !== "string" ||
    typeof line.description !== "string" ||
    typeof line.tax_code !== "string" ||
    typeof net !== "number" ||
    !Number.isSafeInteger(net) ||
    net <= 0
  ) {
    throw new Error("Expense line is incomplete");
  }
  return {
    accountId: line.account_id,
    description: line.description,
    taxCode: line.tax_code,
    netCents: net,
  };
}

type BankLine = {
  date: string;
  description: string;
  amountCents: number;
  duplicate: boolean;
};

function readBankLines(value: unknown): BankLine[] {
  if (!Array.isArray(value)) {
    throw new Error("Bank import needs lines");
  }
  return value.map((item) => {
    const line = asRecord(item, "Bank line");
    const amount = line.amount_cents;
    if (
      typeof line.date !== "string" ||
      typeof line.description !== "string" ||
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount)
    ) {
      throw new Error("Bank line is incomplete");
    }
    return {
      date: line.date,
      description: line.description,
      amountCents: amount,
      duplicate: line.duplicate === true,
    };
  });
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} is not an object`);
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}
