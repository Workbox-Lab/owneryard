const ONES: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

export type SpokenInvoice = {
  customer: string;
  quantity: bigint;
  unitMinor: bigint;
  days: number;
};

/**
 * Reads a short spoken invoice. "eight fifty" is 850 currency units.
 * Returns undefined when the sentence is not an invoice.
 */
export function spokenInvoice(text: string): SpokenInvoice | undefined {
  const match =
    /^invoice\s+([A-Za-z][A-Za-z0-9]*)\s+(.+?)\s+hours?\s+at\s+(.+?),\s+(.+?)\s+days$/i.exec(
      text.trim(),
    );
  if (match === null) {
    return undefined;
  }
  const customer = match[1];
  const quantity = wordsToNumber(match[2] ?? "");
  const units = wordsToNumber(match[3] ?? "");
  const days = wordsToNumber(match[4] ?? "");
  if (
    customer === undefined ||
    quantity === undefined ||
    units === undefined ||
    days === undefined
  ) {
    return undefined;
  }
  return {
    customer,
    quantity: BigInt(quantity),
    unitMinor: BigInt(units) * 100n,
    days,
  };
}

function wordsToNumber(phrase: string): number | undefined {
  const parts = phrase.trim().toLowerCase().split(/\s+/);
  const first = parts[0];
  const second = parts[1];
  if (first === undefined || parts.length > 2) {
    return undefined;
  }
  if (/^\d+$/.test(first) && second === undefined) {
    return Number(first);
  }
  if (second === undefined) {
    return ONES[first] ?? TENS[first];
  }
  const ones = ONES[first];
  const tens = TENS[second];
  if (ones === undefined || tens === undefined) {
    return undefined;
  }
  return ones * 100 + tens;
}

const BOOKKEEPING =
  /\b(slips?|invoices?|payments?|vat|unpaid|expenses?|reports?|receipts?|customers?|suppliers?)\b/i;

/** A linked text that is not about the books. */
export function isOffTopic(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (spokenInvoice(trimmed) !== undefined) {
    return false;
  }
  return !BOOKKEEPING.test(trimmed);
}

/** The scoped refusal. The business name comes from the link. */
export function refusalText(businessName: string): string {
  return `I can only help with bookkeeping for ${businessName}, like slips, invoices, payments, VAT and reports. Try: *how much is unpaid?*`;
}
