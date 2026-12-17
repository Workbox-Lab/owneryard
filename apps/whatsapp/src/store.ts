import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";

import type { AuditLog } from "@tallyhand/core";
import type { Role } from "@tallyhand/core";

import {
  codeHash,
  openPhone,
  phoneDigits,
  phoneHash,
  sealPhone,
} from "./phone.js";
import {
  LINK_FAILED_REPLY,
  linkedReply,
  UNKNOWN_NUMBER_REPLY,
  UNLINKED_REPLY,
} from "./replies.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export type Reply = {
  to: string;
  body: string;
  payload?: unknown;
  messageId?: string;
};

export type StoredMessage = {
  wamid: string;
  businessId: string | null;
  direction: "inbound" | "status";
  type: string;
  status: string;
  pricingCategory: string | null;
  pricingType: string | null;
  at: string;
};

export type StoredLink = {
  id: string;
  businessId: string;
  userId: string;
  role: Role;
  businessName: string;
  phoneHash: string;
  phoneEnc: string;
  verifiedAt: string;
  revokedAt: string | null;
};

export type InboundNotice = {
  from: string;
  wamid: string;
  type: string;
  body: string;
  at: string;
  replyId?: string;
  contextId?: string;
  mediaId?: string;
  linked?: StoredLink;
};

type CodeRecord = {
  id: string;
  userId: string;
  businessId: string;
  businessName: string;
  role: Role;
  phoneEnc: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
};

export type InboundHandlers = {
  onReply?: (input: InboundNotice) => Promise<void> | void;
  onLinked?: (
    input: InboundNotice & { linked: StoredLink },
  ) => Promise<void> | void;
};

export type LinkCodeResult = {
  code: string;
  expiresAt: string;
  href: string;
};

/**
 * Link codes, links, and webhook rows for one process.
 * A reply is recorded here. Nothing is sent on a network.
 */
export class WhatsAppStore {
  readonly replies: Reply[] = [];
  private readonly codes: CodeRecord[] = [];
  private readonly links: StoredLink[] = [];
  private readonly messages = new Map<string, StoredMessage>();

  constructor(
    private readonly options: {
      sealKey: string;
      displayNumber: string;
      now: () => Date;
      audit: AuditLog;
      code?: () => string;
      handlers?: InboundHandlers;
    },
  ) {}

  createLinkCode(input: {
    userId: string;
    businessId: string;
    businessName: string;
    phoneE164: string;
    role: Role;
  }): LinkCodeResult {
    assertCanLink(input.role);
    const digits = phoneDigits(input.phoneE164);
    const code = this.options.code?.() ?? randomCode();
    if (!/^\d{6}$/.test(code)) {
      throw new Error("A link code must be 6 digits");
    }
    const expiresAt = this.options.now().getTime() + CODE_TTL_MS;
    this.codes.push({
      id: randomUUID(),
      userId: input.userId,
      businessId: input.businessId,
      businessName: input.businessName,
      role: input.role,
      phoneEnc: sealPhone(this.options.sealKey, digits),
      codeHash: codeHash(code),
      expiresAt,
      attempts: 0,
    });
    const display = phoneDigits(this.options.displayNumber);
    return {
      code,
      expiresAt: new Date(expiresAt).toISOString(),
      href: `https://wa.me/${display}?text=${encodeURIComponent(`LINK ${code}`)}`,
    };
  }

  /**
   * Applies one inbound text or non-text message.
   * Unknown numbers get the fixed reply and nothing else.
   */
  async receiveMessage(input: {
    from: string;
    wamid: string;
    type: string;
    body: string;
    at: string;
    replyId?: string;
    contextId?: string;
    mediaId?: string;
  }): Promise<void> {
    const digits = safeDigits(input.from);
    const linked = digits === undefined ? undefined : this.activeLink(digits);
    this.upsert({
      wamid: input.wamid,
      businessId: linked?.businessId ?? null,
      direction: "inbound",
      type: input.type,
      status: "received",
      pricingCategory: null,
      pricingType: null,
      at: input.at,
    });
    const notice: InboundNotice = {
      ...input,
      ...(linked !== undefined ? { linked } : {}),
    };
    if (
      input.replyId !== undefined &&
      this.options.handlers?.onReply !== undefined
    ) {
      await this.options.handlers.onReply(notice);
      return;
    }
    if (digits === undefined) {
      this.reply(input.from, UNKNOWN_NUMBER_REPLY);
      return;
    }
    const code = readCode(input.body);
    if (code !== undefined) {
      this.applyCode(digits, code);
      return;
    }
    if (readUnlink(input.body) && linked !== undefined) {
      this.unlink(linked, digits);
      return;
    }
    if (linked !== undefined && this.options.handlers?.onLinked !== undefined) {
      await this.options.handlers.onLinked({ ...notice, linked });
      return;
    }
    if (linked === undefined) {
      this.reply(digits, UNKNOWN_NUMBER_REPLY);
    }
  }

  /** Stores a status, including pricing category and type. */
  receiveStatus(input: {
    wamid: string;
    status: string;
    at: string;
    pricingCategory: string | null;
    pricingType: string | null;
  }): void {
    const current = this.messages.get(input.wamid);
    this.messages.set(input.wamid, {
      wamid: input.wamid,
      businessId: current?.businessId ?? null,
      direction: current?.direction ?? "status",
      type: current?.type ?? "status",
      status: input.status,
      pricingCategory: input.pricingCategory,
      pricingType: input.pricingType,
      at: input.at,
    });
  }

  listMessages(): readonly StoredMessage[] {
    return [...this.messages.values()];
  }

  listLinks(): readonly StoredLink[] {
    return this.links.map((link) => ({ ...link }));
  }

  private applyCode(fromDigits: string, code: string): void {
    const record = this.findCode(code);
    if (record === undefined) {
      this.reply(fromDigits, UNKNOWN_NUMBER_REPLY);
      return;
    }
    record.attempts += 1;
    const expired = record.expiresAt <= this.options.now().getTime();
    const phone = openPhone(this.options.sealKey, record.phoneEnc);
    const rightNumber = phone === fromDigits;
    if (expired || !rightNumber || record.attempts > MAX_ATTEMPTS) {
      this.reply(fromDigits, LINK_FAILED_REPLY);
      return;
    }
    const verifiedAt = this.options.now().toISOString();
    const link: StoredLink = {
      id: randomUUID(),
      businessId: record.businessId,
      userId: record.userId,
      phoneHash: phoneHash(fromDigits),
      phoneEnc: record.phoneEnc,
      role: record.role,
      businessName: record.businessName,
      verifiedAt,
      revokedAt: null,
    };
    this.links.push(link);
    this.removeCode(record.id);
    void this.options.audit.append(
      {
        businessId: link.businessId,
        actorType: "user",
        actorId: link.userId,
        channel: "whatsapp",
        kind: "wa.linked",
        targetType: "whatsapp_link",
        targetId: link.id,
        data: { phoneHash: link.phoneHash },
      },
      verifiedAt,
    );
    this.reply(fromDigits, linkedReply(record.businessName));
  }

  private unlink(link: StoredLink, digits: string): void {
    link.revokedAt = this.options.now().toISOString();
    void this.options.audit.append(
      {
        businessId: link.businessId,
        actorType: "user",
        actorId: link.userId,
        channel: "whatsapp",
        kind: "wa.unlinked",
        targetType: "whatsapp_link",
        targetId: link.id,
        data: { phoneHash: link.phoneHash },
      },
      link.revokedAt,
    );
    this.reply(digits, UNLINKED_REPLY);
  }

  private activeLink(digits: string): StoredLink | undefined {
    const hash = phoneHash(digits);
    return this.links.find(
      (link) => link.phoneHash === hash && link.revokedAt === null,
    );
  }

  private findCode(code: string): CodeRecord | undefined {
    const hash = Buffer.from(codeHash(code), "hex");
    return this.codes.find((record) => hashesMatch(record.codeHash, hash));
  }

  private removeCode(id: string): void {
    const index = this.codes.findIndex((record) => record.id === id);
    if (index >= 0) {
      this.codes.splice(index, 1);
    }
  }

  private reply(to: string, body: string): void {
    this.replies.push({ to, body });
  }

  private upsert(message: StoredMessage): void {
    const current = this.messages.get(message.wamid);
    if (current === undefined) {
      this.messages.set(message.wamid, message);
      return;
    }
    this.messages.set(message.wamid, {
      ...current,
      businessId: message.businessId ?? current.businessId,
      type: message.type,
      status:
        current.pricingCategory === null ? message.status : current.status,
    });
  }
}

function assertCanLink(role: Role): void {
  switch (role) {
    case "owner":
    case "staff":
      return;
    case "accountant":
      throw new Error("An accountant cannot link a number");
    default: {
      const unexpected: never = role;
      throw new Error(`Unknown role: ${String(unexpected)}`);
    }
  }
}

function randomCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function readCode(body: string): string | undefined {
  const match = /^link\s+(\d{6})$/i.exec(body.trim());
  return match?.[1];
}

function readUnlink(body: string): boolean {
  return /^unlink$/i.test(body.trim());
}

function safeDigits(input: string): string | undefined {
  try {
    return phoneDigits(input);
  } catch {
    return undefined;
  }
}

function hashesMatch(storedHex: string, presented: Buffer): boolean {
  const stored = Buffer.from(storedHex, "hex");
  if (stored.length !== presented.length) {
    return false;
  }
  return timingSafeEqual(stored, presented);
}
