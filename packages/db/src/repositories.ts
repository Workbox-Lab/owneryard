import { and, eq } from "drizzle-orm";

import type { Database } from "./client.js";
import {
  auditEvents,
  bankAccounts,
  bankImports,
  bankLines,
  businesses,
  categorisationRules,
  conversations,
  documents,
  emp201Drafts,
  ledgerConnections,
  ledgerMappings,
  memberships,
  messages,
  modelSettings,
  notes,
  proposals,
  secrets,
  taxCodes,
  users,
  vatDrafts,
  waCardState,
  waLinkCodes,
  waMessages,
  whatsappLinks,
} from "./schema/index.js";

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error("Expected a database row");
  }
  return row;
}

function first<T>(rows: T[]): T | null {
  return rows[0] ?? null;
}

/**
 * Row access for the schema. Business-scoped reads always filter on
 * `business_id`, so a row from another business is not returned.
 * Audit events can be appended and read. They cannot be changed here.
 */
export function createRepositories(db: Database) {
  return {
    users: {
      insert(values: typeof users.$inferInsert) {
        return db.insert(users).values(values).returning().then(one);
      },
      getByEmail(email: string) {
        return db
          .select()
          .from(users)
          .where(eq(users.email, email))
          .limit(1)
          .then(first);
      },
    },
    businesses: {
      insert(values: typeof businesses.$inferInsert) {
        return db.insert(businesses).values(values).returning().then(one);
      },
      getById(id: string) {
        return db
          .select()
          .from(businesses)
          .where(eq(businesses.id, id))
          .limit(1)
          .then(first);
      },
    },
    memberships: {
      insert(values: typeof memberships.$inferInsert) {
        return db.insert(memberships).values(values).returning().then(one);
      },
      get(userId: string, businessId: string) {
        return db
          .select()
          .from(memberships)
          .where(
            and(
              eq(memberships.userId, userId),
              eq(memberships.businessId, businessId),
            ),
          )
          .limit(1)
          .then(first);
      },
      listForUser(userId: string) {
        return db
          .select()
          .from(memberships)
          .where(eq(memberships.userId, userId));
      },
    },
    secrets: {
      insert(values: typeof secrets.$inferInsert) {
        return db.insert(secrets).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(secrets)
          .where(and(eq(secrets.businessId, businessId), eq(secrets.id, id)))
          .limit(1)
          .then(first);
      },
    },
    ledgerConnections: {
      insert(values: typeof ledgerConnections.$inferInsert) {
        return db
          .insert(ledgerConnections)
          .values(values)
          .returning()
          .then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(ledgerConnections)
          .where(
            and(
              eq(ledgerConnections.businessId, businessId),
              eq(ledgerConnections.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
      listForBusiness(businessId: string) {
        return db
          .select()
          .from(ledgerConnections)
          .where(eq(ledgerConnections.businessId, businessId));
      },
    },
    ledgerMappings: {
      insert(values: typeof ledgerMappings.$inferInsert) {
        return db.insert(ledgerMappings).values(values).returning().then(one);
      },
      get(businessId: string, kind: string, tallyhandKey: string) {
        return db
          .select()
          .from(ledgerMappings)
          .where(
            and(
              eq(ledgerMappings.businessId, businessId),
              eq(ledgerMappings.kind, kind),
              eq(ledgerMappings.tallyhandKey, tallyhandKey),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    taxCodes: {
      insert(values: typeof taxCodes.$inferInsert) {
        return db.insert(taxCodes).values(values).returning().then(one);
      },
      get(businessId: string, code: string) {
        return db
          .select()
          .from(taxCodes)
          .where(
            and(eq(taxCodes.businessId, businessId), eq(taxCodes.code, code)),
          )
          .limit(1)
          .then(first);
      },
      list(businessId: string) {
        return db
          .select()
          .from(taxCodes)
          .where(eq(taxCodes.businessId, businessId));
      },
      setLedgerTaxRate(
        businessId: string,
        code: string,
        ledgerTaxRateId: string,
      ) {
        return db
          .update(taxCodes)
          .set({ ledgerTaxRateId })
          .where(
            and(eq(taxCodes.businessId, businessId), eq(taxCodes.code, code)),
          )
          .returning()
          .then(one);
      },
    },
    proposals: {
      insert(values: typeof proposals.$inferInsert) {
        return db.insert(proposals).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(proposals)
          .where(
            and(eq(proposals.businessId, businessId), eq(proposals.id, id)),
          )
          .limit(1)
          .then(first);
      },
    },
    audit: {
      append(values: typeof auditEvents.$inferInsert) {
        return db.insert(auditEvents).values(values).returning().then(one);
      },
      list(businessId: string) {
        return db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.businessId, businessId));
      },
    },
    documents: {
      insert(values: typeof documents.$inferInsert) {
        return db.insert(documents).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(documents)
          .where(
            and(eq(documents.businessId, businessId), eq(documents.id, id)),
          )
          .limit(1)
          .then(first);
      },
    },
    bankAccounts: {
      insert(values: typeof bankAccounts.$inferInsert) {
        return db.insert(bankAccounts).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(bankAccounts)
          .where(
            and(
              eq(bankAccounts.businessId, businessId),
              eq(bankAccounts.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    bankImports: {
      insert(values: typeof bankImports.$inferInsert) {
        return db.insert(bankImports).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(bankImports)
          .where(
            and(eq(bankImports.businessId, businessId), eq(bankImports.id, id)),
          )
          .limit(1)
          .then(first);
      },
    },
    bankLines: {
      insert(values: typeof bankLines.$inferInsert) {
        return db.insert(bankLines).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(bankLines)
          .where(
            and(eq(bankLines.businessId, businessId), eq(bankLines.id, id)),
          )
          .limit(1)
          .then(first);
      },
    },
    categorisationRules: {
      insert(values: typeof categorisationRules.$inferInsert) {
        return db
          .insert(categorisationRules)
          .values(values)
          .returning()
          .then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(categorisationRules)
          .where(
            and(
              eq(categorisationRules.businessId, businessId),
              eq(categorisationRules.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    vatDrafts: {
      insert(values: typeof vatDrafts.$inferInsert) {
        return db.insert(vatDrafts).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(vatDrafts)
          .where(
            and(eq(vatDrafts.businessId, businessId), eq(vatDrafts.id, id)),
          )
          .limit(1)
          .then(first);
      },
    },
    emp201Drafts: {
      insert(values: typeof emp201Drafts.$inferInsert) {
        return db.insert(emp201Drafts).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(emp201Drafts)
          .where(
            and(
              eq(emp201Drafts.businessId, businessId),
              eq(emp201Drafts.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    notes: {
      insert(values: typeof notes.$inferInsert) {
        return db.insert(notes).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(notes)
          .where(and(eq(notes.businessId, businessId), eq(notes.id, id)))
          .limit(1)
          .then(first);
      },
    },
    whatsappLinks: {
      insert(values: typeof whatsappLinks.$inferInsert) {
        return db.insert(whatsappLinks).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(whatsappLinks)
          .where(
            and(
              eq(whatsappLinks.businessId, businessId),
              eq(whatsappLinks.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    waLinkCodes: {
      insert(values: typeof waLinkCodes.$inferInsert) {
        return db.insert(waLinkCodes).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(waLinkCodes)
          .where(
            and(eq(waLinkCodes.businessId, businessId), eq(waLinkCodes.id, id)),
          )
          .limit(1)
          .then(first);
      },
    },
    waMessages: {
      insert(values: typeof waMessages.$inferInsert) {
        return db.insert(waMessages).values(values).returning().then(one);
      },
      getByWamid(wamid: string) {
        return db
          .select()
          .from(waMessages)
          .where(eq(waMessages.wamid, wamid))
          .limit(1)
          .then(first);
      },
    },
    conversations: {
      insert(values: typeof conversations.$inferInsert) {
        return db.insert(conversations).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(conversations)
          .where(
            and(
              eq(conversations.businessId, businessId),
              eq(conversations.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    messages: {
      insert(values: typeof messages.$inferInsert) {
        return db.insert(messages).values(values).returning().then(one);
      },
      getForConversation(conversationId: string, id: string) {
        return db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, conversationId),
              eq(messages.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
    waCardState: {
      insert(values: typeof waCardState.$inferInsert) {
        return db.insert(waCardState).values(values).returning().then(one);
      },
      save(values: typeof waCardState.$inferInsert) {
        return db
          .insert(waCardState)
          .values(values)
          .onConflictDoUpdate({
            target: waCardState.messageId,
            set: { source: values.source, state: values.state },
          })
          .returning()
          .then(one);
      },
      get(messageId: string) {
        return db
          .select()
          .from(waCardState)
          .where(eq(waCardState.messageId, messageId))
          .limit(1)
          .then(first);
      },
    },
    modelSettings: {
      insert(values: typeof modelSettings.$inferInsert) {
        return db.insert(modelSettings).values(values).returning().then(one);
      },
      getForBusiness(businessId: string, id: string) {
        return db
          .select()
          .from(modelSettings)
          .where(
            and(
              eq(modelSettings.businessId, businessId),
              eq(modelSettings.id, id),
            ),
          )
          .limit(1)
          .then(first);
      },
    },
  };
}
