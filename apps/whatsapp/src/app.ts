import { MemoryAuditLog, type AuditLog, type Role } from "@tallyhand/core";
import { Hono } from "hono";

import { MemoryDedupe } from "./dedupe.js";
import { cardHandlers, type CardDeps } from "./flow.js";
import { dedupeKey, parseWebhook, type InboundMessage } from "./payload.js";
import { signaturesMatch } from "./signature.js";
import {
  WhatsAppStore,
  type InboundHandlers,
  type LinkCodeResult,
  type Reply,
  type StoredLink,
  type StoredMessage,
} from "./store.js";

export type WhatsAppOptions = {
  appSecret: string;
  verifyToken: string;
  displayNumber: string;
  sealKey: string;
  now?: () => Date;
  audit?: AuditLog;
  code?: () => string;
  cards?: CardDeps;
};

export type WhatsAppHost = {
  app: Hono;
  settle(): Promise<void>;
  queued(): readonly string[];
  replies(): readonly Reply[];
  links(): readonly StoredLink[];
  messages(): readonly StoredMessage[];
  createLinkCode(input: {
    userId: string;
    businessId: string;
    businessName: string;
    phoneE164: string;
    role: Role;
  }): LinkCodeResult;
};

/**
 * Webhook host. A bad signature is rejected before anything is queued.
 * A good signature queues the body and returns 200 without waiting for it.
 * Replies are recorded on the host. This does not call a network.
 */
export function createWhatsAppHost(options: WhatsAppOptions): WhatsAppHost {
  const now = options.now ?? (() => new Date());
  const handlers: InboundHandlers = {};
  const store = new WhatsAppStore({
    sealKey: options.sealKey,
    displayNumber: options.displayNumber,
    now,
    audit: options.audit ?? new MemoryAuditLog(),
    handlers,
    ...(options.code !== undefined ? { code: options.code } : {}),
  });
  if (options.cards !== undefined) {
    const wired = cardHandlers(store, {
      ...options.cards,
      audit: options.cards.audit,
    });
    handlers.onReply = wired.onReply;
    handlers.onLinked = wired.onLinked;
  }
  const dedupe = new MemoryDedupe(now);
  const queued: string[] = [];
  const inflight: Promise<void>[] = [];
  const app = new Hono();

  app.get("/webhooks/whatsapp", (c) => {
    const mode = c.req.query("hub.mode");
    const token = c.req.query("hub.verify_token");
    const challenge = c.req.query("hub.challenge");
    if (
      mode !== "subscribe" ||
      token !== options.verifyToken ||
      challenge === undefined ||
      challenge.length === 0
    ) {
      return c.body(null, 403);
    }
    return c.text(challenge);
  });

  app.post("/webhooks/whatsapp", async (c) => {
    const body = new Uint8Array(await c.req.arrayBuffer());
    if (
      !signaturesMatch(
        options.appSecret,
        body,
        c.req.header("x-hub-signature-256"),
      )
    ) {
      return c.body(null, 401);
    }
    const raw = new TextDecoder().decode(body);
    const parsed = parseWebhook(raw, now().toISOString());
    const keys = claimNew(parsed, dedupe);
    if (keys.length === 0) {
      return c.body(null, 200);
    }
    queued.push(...keys);
    const run = Promise.resolve().then(() =>
      apply(store, parsed, new Set(keys), now().toISOString()),
    );
    inflight.push(run);
    return c.body(null, 200);
  });

  return {
    app,
    async settle() {
      const batch = inflight.splice(0);
      await Promise.all(batch);
    },
    queued: () => queued,
    replies: () => store.replies,
    links: () => store.listLinks(),
    messages: () => store.listMessages(),
    createLinkCode: (input) => store.createLinkCode(input),
  };
}

function claimNew(
  parsed: ReturnType<typeof parseWebhook>,
  dedupe: MemoryDedupe,
): string[] {
  const keys: string[] = [];
  for (const message of parsed.messages) {
    const key = dedupeKey("message", message.wamid);
    if (dedupe.claim(key)) {
      keys.push(key);
    }
  }
  for (const status of parsed.statuses) {
    const key = dedupeKey("status", status.wamid, status.status);
    if (dedupe.claim(key)) {
      keys.push(key);
    }
  }
  return keys;
}

async function apply(
  store: WhatsAppStore,
  parsed: ReturnType<typeof parseWebhook>,
  keys: ReadonlySet<string>,
  fallbackAt: string,
): Promise<void> {
  for (const message of parsed.messages) {
    if (!keys.has(dedupeKey("message", message.wamid))) {
      continue;
    }
    await store.receiveMessage(noticeFrom(message, fallbackAt));
  }
  for (const status of parsed.statuses) {
    if (!keys.has(dedupeKey("status", status.wamid, status.status))) {
      continue;
    }
    store.receiveStatus(status);
  }
}

function noticeFrom(message: InboundMessage, fallbackAt: string) {
  return {
    from: message.from,
    wamid: message.wamid,
    type: message.type,
    body: message.body,
    at: message.at || fallbackAt,
    ...(message.replyId !== undefined ? { replyId: message.replyId } : {}),
    ...(message.contextId !== undefined
      ? { contextId: message.contextId }
      : {}),
    ...(message.mediaId !== undefined ? { mediaId: message.mediaId } : {}),
  };
}
