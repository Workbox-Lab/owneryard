import type {
  CommitRequest,
  CommitResult,
  LedgerCommitter,
} from "@tallyhand/core";
import type { CountryPack } from "@tallyhand/core";
import type { LedgerAdapter } from "@tallyhand/ledger";

/**
 * Posts an approved `create_invoice` proposal into the ledger.
 * Other kinds stay unposted until a later milestone handles them.
 */
export function invoiceCommitter(
  ledger: LedgerAdapter,
  pack: CountryPack,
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
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error("Invoice line is not an object");
    }
    const line = item as Record<string, unknown>;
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

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}
