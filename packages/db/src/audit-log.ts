import {
  auditHash,
  getAuditLog,
  type AuditDraft,
  type AuditEventBody,
  type AuditLog,
  type ChainedAuditEvent,
} from "@tallyhand/core";
import { asc, desc, eq } from "drizzle-orm";

import type { Database } from "./client.js";
import { auditEvents } from "./schema/index.js";

function actorType(value: string): AuditEventBody["actorType"] {
  switch (value) {
    case "user":
    case "system":
    case "agent":
      return value;
    default:
      throw new Error(`Unknown audit actor: ${value}`);
  }
}

/** Persists the hash chain. UPDATE and DELETE are rejected by the trigger. */
export function createAuditLog(db: Database): AuditLog & {
  read(businessId: string): Promise<ReturnType<typeof getAuditLog>>;
} {
  return {
    async append(draft: AuditDraft, at: string): Promise<ChainedAuditEvent> {
      return db.transaction(async (tx) => {
        const previous = await tx
          .select({ hash: auditEvents.hash })
          .from(auditEvents)
          .where(eq(auditEvents.businessId, draft.businessId))
          .orderBy(desc(auditEvents.id))
          .limit(1);
        const prevHash = previous[0]?.hash ?? "";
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
        const hash = auditHash(prevHash, body);
        await tx.insert(auditEvents).values({
          businessId: body.businessId,
          at: new Date(at),
          actorType: body.actorType,
          actorId: body.actorId,
          channel: body.channel,
          kind: body.kind,
          targetType: body.targetType,
          targetId: body.targetId,
          data: body.data,
          prevHash,
          hash,
        });
        return { prevHash, hash, body };
      });
    },

    async read(businessId: string) {
      const rows = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.businessId, businessId))
        .orderBy(asc(auditEvents.id));
      const events: ChainedAuditEvent[] = rows.map((row) => ({
        prevHash: row.prevHash,
        hash: row.hash,
        body: {
          businessId: row.businessId,
          at: row.at.toISOString(),
          actorType: actorType(row.actorType),
          actorId: row.actorId,
          channel: row.channel,
          kind: row.kind,
          targetType: row.targetType,
          targetId: row.targetId,
          data: row.data,
        },
      }));
      return getAuditLog(events);
    },
  };
}
