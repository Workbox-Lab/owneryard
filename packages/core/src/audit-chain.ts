import { createHash } from "node:crypto";

import { canonicalJson } from "./canonical.js";

export type AuditActorType = "user" | "system" | "agent";

/** The hashed body. `hash` is stored beside it, not inside it. */
export type AuditEventBody = {
  businessId: string;
  at: string;
  actorType: AuditActorType;
  actorId: string;
  channel: string;
  kind: string;
  targetType: string;
  targetId: string;
  data: Record<string, unknown>;
};

export type ChainedAuditEvent = {
  prevHash: string;
  hash: string;
  body: AuditEventBody;
};

export type AuditDraft = {
  businessId: string;
  actorType: AuditActorType;
  actorId: string;
  channel: string;
  kind: string;
  targetType: string;
  targetId: string;
  data: Record<string, unknown>;
  at?: string;
};

export type AuditLogView = {
  events: readonly ChainedAuditEvent[];
  chainValid: boolean;
};

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function previewHash(preview: unknown): string {
  return sha256(canonicalJson(preview));
}

/** `hash = sha256(prev_hash || canonical_json(event))` for one business. */
export function auditHash(prevHash: string, body: AuditEventBody): string {
  return sha256(prevHash + canonicalJson(body));
}

export function chainValid(events: readonly ChainedAuditEvent[]): boolean {
  let previous = "";
  for (const event of events) {
    if (event.prevHash !== previous) {
      return false;
    }
    if (event.hash !== auditHash(event.prevHash, event.body)) {
      return false;
    }
    previous = event.hash;
  }
  return true;
}

export type AuditLog = {
  append(
    draft: AuditDraft,
    at: string,
  ): ChainedAuditEvent | Promise<ChainedAuditEvent>;
};

export function getAuditLog(
  events: readonly ChainedAuditEvent[],
): AuditLogView {
  return { events, chainValid: chainValid(events) };
}

/** In-memory chain, one hash list per business. */
export class MemoryAuditLog {
  private readonly events: ChainedAuditEvent[] = [];

  append(draft: AuditDraft, at: string): ChainedAuditEvent {
    const previous = this.lastHash(draft.businessId);
    const body: AuditEventBody = {
      businessId: draft.businessId,
      at,
      actorType: draft.actorType,
      actorId: draft.actorId,
      channel: draft.channel,
      kind: draft.kind,
      targetType: draft.targetType,
      targetId: draft.targetId,
      data: draft.data,
    };
    const event: ChainedAuditEvent = {
      prevHash: previous,
      hash: auditHash(previous, body),
      body,
    };
    this.events.push(event);
    return event;
  }

  read(businessId: string): AuditLogView {
    return getAuditLog(
      this.events.filter((event) => event.body.businessId === businessId),
    );
  }

  private lastHash(businessId: string): string {
    let hash = "";
    for (const event of this.events) {
      if (event.body.businessId === businessId) {
        hash = event.hash;
      }
    }
    return hash;
  }
}
