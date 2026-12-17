export type InboundMessage = {
  from: string;
  wamid: string;
  type: string;
  body: string;
  at: string;
  replyId?: string;
  contextId?: string;
  mediaId?: string;
};

export type StatusEvent = {
  wamid: string;
  status: string;
  at: string;
  pricingCategory: string | null;
  pricingType: string | null;
};

export type ParsedWebhook = {
  messages: readonly InboundMessage[];
  statuses: readonly StatusEvent[];
};

/** Reads a webhook body. A body that is not the expected shape yields nothing. */
export function parseWebhook(raw: string, fallbackAt: string): ParsedWebhook {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { messages: [], statuses: [] };
  }
  const messages: InboundMessage[] = [];
  const statuses: StatusEvent[] = [];
  for (const value of valuesOf(parsed)) {
    for (const message of arrayOf(value.messages)) {
      const read = readMessage(message, fallbackAt);
      if (read !== undefined) {
        messages.push(read);
      }
    }
    for (const status of arrayOf(value.statuses)) {
      const read = readStatus(status, fallbackAt);
      if (read !== undefined) {
        statuses.push(read);
      }
    }
  }
  return { messages, statuses };
}

/** Idempotency keys. A repeated message id is separate from a status id. */
export function dedupeKey(
  kind: "message" | "status",
  id: string,
  status?: string,
): string {
  switch (kind) {
    case "message":
      return `wa:msg:${id}`;
    case "status":
      return `wa:status:${id}:${status ?? ""}`;
    default: {
      const unexpected: never = kind;
      throw new Error(`Unknown webhook kind: ${String(unexpected)}`);
    }
  }
}

function valuesOf(parsed: unknown): Record<string, unknown>[] {
  const values: Record<string, unknown>[] = [];
  for (const entry of arrayOf(record(parsed)?.entry)) {
    for (const change of arrayOf(record(entry)?.changes)) {
      const value = record(record(change)?.value);
      if (value !== undefined) {
        values.push(value);
      }
    }
  }
  return values;
}

function readMessage(
  value: unknown,
  fallbackAt: string,
): InboundMessage | undefined {
  const message = record(value);
  const from = text(message?.from);
  const wamid = text(message?.id);
  const type = text(message?.type);
  if (from === undefined || wamid === undefined || type === undefined) {
    return undefined;
  }
  const textBody = record(message?.text);
  const interactive = record(message?.interactive);
  const button = record(interactive?.button_reply);
  const list = record(interactive?.list_reply);
  const replyId = text(button?.id) ?? text(list?.id);
  const contextId = text(record(message?.context)?.id);
  const mediaId =
    text(record(message?.image)?.id) ??
    text(record(message?.audio)?.id) ??
    text(record(message?.document)?.id);
  return {
    from,
    wamid,
    type,
    body:
      text(textBody?.body) ?? text(button?.title) ?? text(list?.title) ?? "",
    at: unixOr(text(message?.timestamp), fallbackAt),
    ...(replyId !== undefined ? { replyId } : {}),
    ...(contextId !== undefined ? { contextId } : {}),
    ...(mediaId !== undefined ? { mediaId } : {}),
  };
}

function readStatus(
  value: unknown,
  fallbackAt: string,
): StatusEvent | undefined {
  const status = record(value);
  const wamid = text(status?.id);
  const name = text(status?.status);
  if (wamid === undefined || name === undefined) {
    return undefined;
  }
  const pricing = record(status?.pricing);
  return {
    wamid,
    status: name,
    at: unixOr(text(status?.timestamp), fallbackAt),
    pricingCategory: text(pricing?.category) ?? null,
    pricingType: text(pricing?.type) ?? null,
  };
}

function unixOr(timestamp: string | undefined, fallbackAt: string): string {
  if (timestamp === undefined || !/^\d+$/.test(timestamp)) {
    return fallbackAt;
  }
  return new Date(Number(timestamp) * 1000).toISOString();
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }
  return value;
}
