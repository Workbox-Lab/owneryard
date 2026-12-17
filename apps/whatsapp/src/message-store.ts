import type { MessageState, MessageStore } from "@openuidev/channels";
import { createRepositories, type Database } from "@tallyhand/db";

/** Persists card source and state in `wa_card_state`. */
export function postgresMessageStore(db: Database): MessageStore {
  const repositories = createRepositories(db);
  return {
    async get(ref) {
      const row = await repositories.waCardState.get(ref.messageId);
      if (row === null) {
        return undefined;
      }
      return { source: row.source, state: asState(row.state) };
    },
    async save(ref, message) {
      await repositories.waCardState.save({
        messageId: ref.messageId,
        source: message.source,
        state: message.state,
      });
    },
  };
}

function asState(value: unknown): MessageState["state"] {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as MessageState["state"];
  }
  return {};
}
