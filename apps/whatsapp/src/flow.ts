import type { MessageStore } from "@openuidev/channels";
import {
  ServiceWindow,
  allowedSend,
  editListSource,
  proposalCardSource,
  renderWhatsApp,
  type CardButton,
} from "@tallyhand/wa-cards";
import {
  ProposalError,
  type AuditLog,
  type ProposalBook,
} from "@tallyhand/core";

import { isOffTopic, refusalText, spokenInvoice } from "./invoice.js";
import type { WhatsAppStore, InboundNotice, StoredLink } from "./store.js";

export const REVIEW_ON_WEB = "Review on web";
const MIN_CONFIDENCE = 0.85;

export type SlipRead = {
  supplier: string;
  dateLabel: string;
  totalMinor: bigint;
  vatMinor: bigint;
  category: string;
  confidence: number;
};

export type PricedLine = {
  netMinor: bigint;
  vatMinor: bigint;
  totalMinor: bigint;
};

export type CardDeps = {
  book: ProposalBook;
  audit: AuditLog;
  messages: MessageStore;
  formatMoney(minor: bigint): string;
  waApproveMaxMinor: bigint;
  readSlip(bytes: Uint8Array, mime: string): Promise<SlipRead>;
  transcribe(bytes: Uint8Array, mime: string): Promise<{ text: string }>;
  price(input: { quantity: bigint; unitMinor: bigint }): PricedLine;
  media(id: string): { bytes: Uint8Array; mime: string } | undefined;
};

const EDIT_OPTIONS = [
  { value: "cat", label: "Category" },
  {
    value: "tax",
    label: "VAT treatment",
    description: "Standard / zero-rated / no VAT claim",
  },
  { value: "amt", label: "Amount or VAT" },
  { value: "date", label: "Date" },
  { value: "personal", label: "Not a business expense" },
] as const;

/** Card, voice, refusal, and button behaviour for a linked number. */
export function cardHandlers(store: WhatsAppStore, deps: CardDeps) {
  const window = new ServiceWindow();
  return {
    onReply: (input: InboundNotice) => onReply(store, deps, window, input),
    onLinked: (input: InboundNotice & { linked: StoredLink }) =>
      onLinked(store, deps, window, input),
  };
}

async function onLinked(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice & { linked: StoredLink },
): Promise<void> {
  const at = new Date(input.at);
  window.noteInbound(input.from, at);
  switch (input.type) {
    case "image":
    case "document":
      await slipCard(store, deps, window, input);
      return;
    case "audio":
      await voiceCard(store, deps, window, input);
      return;
    case "text":
      if (isOffTopic(input.body)) {
        recordSession(
          store,
          window,
          input.from,
          at,
          refusalText(input.linked.businessName),
        );
      }
      return;
    default:
      return;
  }
}

async function onReply(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice,
): Promise<void> {
  const at = new Date(input.at);
  window.noteInbound(input.from, at);
  const saved =
    input.contextId === undefined
      ? undefined
      : await deps.messages.get(cardRef(input.contextId));
  const state = saved?.state;
  const proposalId = textField(state, "proposalId");
  const previewHash = textField(state, "previewHash");
  const businessId = textField(state, "businessId") ?? "unknown";
  const tap = replyTap(state, input.replyId);
  if (input.linked === undefined) {
    await deps.audit.append(
      {
        businessId,
        actorType: "user",
        actorId: "unlinked",
        channel: "whatsapp",
        kind: "wa.ignored",
        targetType: "proposal",
        targetId: proposalId ?? input.wamid,
        data: { reason: "unlinked" },
      },
      input.at,
    );
    return;
  }
  if (proposalId === undefined || tap === undefined) {
    return;
  }
  const caller = {
    userId: input.linked.userId,
    role: input.linked.role,
    channel: "whatsapp",
  };
  switch (tap) {
    case "approve":
      await approve(
        store,
        deps,
        window,
        input,
        proposalId,
        previewHash ?? "",
        caller,
      );
      return;
    case "reject":
      await deps.book.reject(proposalId, caller);
      recordSession(store, window, input.from, at, "Rejected.");
      return;
    case "edit":
      await sendProgram(
        store,
        deps,
        window,
        input,
        editListSource(
          `What should I change on ${textField(state, "label") ?? "this"}?`,
          EDIT_OPTIONS,
        ),
        state ?? {},
      );
      return;
    case "review":
      recordSession(store, window, input.from, at, REVIEW_ON_WEB);
      return;
    default:
      return;
  }
}

async function slipCard(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice & { linked: StoredLink },
): Promise<void> {
  if (input.mediaId === undefined) {
    return;
  }
  const media = deps.media(input.mediaId);
  if (media === undefined) {
    return;
  }
  const slip = await deps.readSlip(media.bytes, media.mime);
  const created = await deps.book.create({
    businessId: input.linked.businessId,
    caller: callerOf(input.linked),
    kind: "record_expense",
    input: { supplier: slip.supplier },
    ledgerPayload: {},
    preview: {
      supplier: slip.supplier,
      totalMinor: slip.totalMinor.toString(),
    },
    totalMinor: slip.totalMinor,
  });
  const body = [
    `🧾 *${slip.supplier}* · ${slip.dateLabel}`,
    `Total *${deps.formatMoney(slip.totalMinor)}* incl. VAT`,
    `VAT *${deps.formatMoney(slip.vatMinor)}*`,
    slip.category,
  ].join("\n");
  await sendCard(
    store,
    deps,
    window,
    input,
    body,
    created,
    slip.totalMinor,
    slip.confidence,
    slip.supplier,
  );
}

async function voiceCard(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice & { linked: StoredLink },
): Promise<void> {
  if (input.mediaId === undefined) {
    return;
  }
  const media = deps.media(input.mediaId);
  if (media === undefined) {
    return;
  }
  const transcript = await deps.transcribe(media.bytes, media.mime);
  const spoken = spokenInvoice(transcript.text);
  if (spoken === undefined) {
    recordSession(
      store,
      window,
      input.from,
      new Date(input.at),
      refusalText(input.linked.businessName),
    );
    return;
  }
  const priced = deps.price({
    quantity: spoken.quantity,
    unitMinor: spoken.unitMinor,
  });
  const created = await deps.book.create({
    businessId: input.linked.businessId,
    caller: callerOf(input.linked),
    kind: "create_invoice",
    input: { customer: spoken.customer, days: spoken.days },
    ledgerPayload: {},
    preview: {
      customer: spoken.customer,
      totalMinor: priced.totalMinor.toString(),
    },
    totalMinor: priced.totalMinor,
  });
  const body = [
    `Invoice *${spoken.customer}*`,
    `${spoken.quantity.toString()} hours · ${spoken.days.toString()} days`,
    `Total *${deps.formatMoney(priced.totalMinor)}*`,
  ].join("\n");
  await sendCard(
    store,
    deps,
    window,
    input,
    body,
    created,
    priced.totalMinor,
    1,
    spoken.customer,
  );
}

async function sendCard(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice & { linked: StoredLink },
  body: string,
  created: { id: string; previewHash: string },
  totalMinor: bigint,
  confidence: number,
  label: string,
): Promise<void> {
  const canApprove =
    totalMinor <= deps.waApproveMaxMinor && confidence >= MIN_CONFIDENCE;
  const buttons: CardButton[] = [
    canApprove
      ? { name: "approve", label: "Approve", tap: "approve" }
      : { name: "review", label: REVIEW_ON_WEB, tap: "review" },
    { name: "edit", label: "Edit", tap: "edit" },
    { name: "reject", label: "Reject", tap: "reject" },
  ];
  await sendProgram(
    store,
    deps,
    window,
    input,
    proposalCardSource(body, buttons),
    {
      proposalId: created.id,
      previewHash: created.previewHash,
      businessId: input.linked.businessId,
      label,
    },
  );
}

async function sendProgram(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice,
  source: string,
  state: Record<string, unknown>,
): Promise<void> {
  const rendered = await renderWhatsApp(source);
  const messageId = `local:${input.wamid}`;
  const taps = buttonTaps(rendered.output, source);
  await deps.messages.save(cardRef(messageId), {
    source,
    state: { ...state, taps },
  });
  const at = new Date(input.at);
  if (!window.isOpen(input.from, at)) {
    return;
  }
  const body = visibleText(rendered.output, rendered.text);
  const session = allowedSend(true, { kind: "session", body });
  if (session === undefined || session.kind !== "session") {
    return;
  }
  store.replies.push({
    to: input.from,
    body: session.body,
    payload: rendered.output,
    messageId,
  });
}

async function approve(
  store: WhatsAppStore,
  deps: CardDeps,
  window: ServiceWindow,
  input: InboundNotice,
  proposalId: string,
  previewHash: string,
  caller: { userId: string; role: StoredLink["role"]; channel: string },
): Promise<void> {
  try {
    await deps.book.approve(proposalId, previewHash, caller);
  } catch (error) {
    if (error instanceof ProposalError && error.code === "FORBIDDEN") {
      recordSession(
        store,
        window,
        input.from,
        new Date(input.at),
        REVIEW_ON_WEB,
      );
      return;
    }
    throw error;
  }
}

function recordSession(
  store: WhatsAppStore,
  window: ServiceWindow,
  to: string,
  at: Date,
  body: string,
): void {
  const open = window.isOpen(to, at);
  const allowed = allowedSend(open, { kind: "session", body });
  if (allowed === undefined) {
    return;
  }
  store.replies.push({ to, body });
}

function callerOf(link: StoredLink) {
  return {
    userId: link.userId,
    role: link.role,
    channel: "whatsapp",
  };
}

function textField(
  state: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = state?.[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function replyTap(
  state: Record<string, unknown> | undefined,
  replyId: string | undefined,
): string | undefined {
  if (replyId === undefined) {
    return undefined;
  }
  const taps = state?.taps;
  if (typeof taps !== "object" || taps === null) {
    return undefined;
  }
  const tap = (taps as Record<string, unknown>)[replyId];
  return typeof tap === "string" ? tap : undefined;
}

function visibleText(messages: readonly unknown[], fallback: string): string {
  for (const message of messages) {
    if (typeof message !== "object" || message === null) {
      continue;
    }
    const text = (message as { interactive?: { body?: { text?: string } } })
      .interactive?.body?.text;
    if (typeof text === "string" && text.length > 0) {
      return text;
    }
  }
  return fallback;
}

function cardRef(messageId: string) {
  return {
    platform: "whatsapp",
    conversationId: "card",
    messageId,
  };
}

function buttonTaps(
  messages: readonly unknown[],
  source: string,
): Record<string, string> {
  const names = [...source.matchAll(/^(\w+) = Button\(/gm)].map(
    (match) => match[1] ?? "",
  );
  const taps: Record<string, string> = {};
  let index = 0;
  for (const message of messages) {
    if (typeof message !== "object" || message === null) {
      continue;
    }
    const interactive = (message as { interactive?: unknown }).interactive;
    if (typeof interactive !== "object" || interactive === null) {
      continue;
    }
    const action = (interactive as { action?: { buttons?: unknown[] } }).action;
    for (const button of action?.buttons ?? []) {
      if (typeof button !== "object" || button === null) {
        continue;
      }
      const id = (button as { reply?: { id?: string } }).reply?.id;
      const name = names[index];
      index += 1;
      if (id !== undefined && name !== undefined && name.length > 0) {
        taps[id] = name;
      }
    }
  }
  return taps;
}
