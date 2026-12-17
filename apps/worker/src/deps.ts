import type { BankImportProfile } from "@tallyhand/bank-import";
import type { Caller, Deadline, ProposalBook } from "@tallyhand/core";
import type { Llm } from "@tallyhand/llm";

import { EXTRACTION_MIN_CONFIDENCE, REMINDER_LEAD_DAYS } from "./constants.js";

export type MediaBytes = {
  ok: boolean;
  status: number;
  contentLength?: number;
  bytes(): Promise<Uint8Array>;
};

/** HTTP GET used by the media job. Tests pass a fake. */
export type MediaFetch = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<MediaBytes>;

export type StoredDocument = {
  documentId: string;
  bytes: Uint8Array;
  mime: string;
  sha256: string;
};

export type DocumentStore = {
  put(document: StoredDocument): Promise<void>;
  get(documentId: string): Promise<StoredDocument | undefined>;
};

/**
 * A reminder that was recorded and not delivered.
 * `delivered` stays false: this store is not a send.
 */
export type ReminderRecord = {
  businessId: string;
  kind: string;
  due: string;
  recordedAt: string;
  delivered: false;
};

export type ReminderStore = {
  list(): Promise<readonly ReminderRecord[]>;
  add(record: ReminderRecord): Promise<void>;
};

/** A send function the reminder job must not call. */
export type ReminderMessenger = {
  send(record: ReminderRecord): Promise<void>;
};

/** Reads the minor-unit total the ledger stored for a commit. */
export type LedgerTotals = {
  readMinor(ledgerRef: string): Promise<bigint | null>;
};

export type ProposalBooks = {
  businessId: string;
  book: ProposalBook;
};

export type ReminderBusiness = {
  id: string;
  profile: Readonly<Record<string, unknown>>;
};

export type JobDeps = {
  fetch: MediaFetch;
  documents: DocumentStore;
  llm: Llm;
  minConfidence: number;
  profiles: readonly BankImportProfile[];
  books: readonly ProposalBooks[];
  ledgerTotals: LedgerTotals;
  businesses: readonly ReminderBusiness[];
  deadlines(profile: Readonly<Record<string, unknown>>): readonly Deadline[];
  reminders: ReminderStore;
  now(): Date;
  leadDays: number;
  caller: Caller;
  messenger?: ReminderMessenger;
};

/** Adapts the platform fetch to the media job. */
export function fromWebFetch(doFetch: typeof fetch): MediaFetch {
  return async (url, init) => {
    const response = await doFetch(url, {
      ...(init?.headers !== undefined ? { headers: init.headers } : {}),
    });
    const header = response.headers.get("content-length");
    const parsed = header === null ? Number.NaN : Number(header);
    return {
      ok: response.ok,
      status: response.status,
      ...(Number.isFinite(parsed) ? { contentLength: parsed } : {}),
      bytes: async () => new Uint8Array(await response.arrayBuffer()),
    };
  };
}

/** Model client used when no route has been configured. */
export function unconfiguredLlm(): Llm {
  return {
    streamChat() {
      throw new Error("No model route is configured");
    },
    extractStructured() {
      return Promise.reject(new Error("No model route is configured"));
    },
    transcribe() {
      return Promise.reject(new Error("No model route is configured"));
    },
  };
}

/** In-memory documents for a single worker process. */
export class MemoryDocumentStore implements DocumentStore {
  private readonly docs = new Map<string, StoredDocument>();

  put(document: StoredDocument): Promise<void> {
    this.docs.set(document.documentId, document);
    return Promise.resolve();
  }

  get(documentId: string): Promise<StoredDocument | undefined> {
    return Promise.resolve(this.docs.get(documentId));
  }
}

/** In-memory reminder log. Adding a row does not send it. */
export class MemoryReminderStore implements ReminderStore {
  private readonly records: ReminderRecord[] = [];

  list(): Promise<readonly ReminderRecord[]> {
    return Promise.resolve(this.records);
  }

  add(record: ReminderRecord): Promise<void> {
    this.records.push(record);
    return Promise.resolve();
  }
}

/** Deps for a process that has not been given books, a pack, or a model. */
export function emptyDeps(overrides?: Partial<JobDeps>): JobDeps {
  return {
    fetch: fromWebFetch(fetch),
    documents: new MemoryDocumentStore(),
    llm: unconfiguredLlm(),
    minConfidence: EXTRACTION_MIN_CONFIDENCE,
    profiles: [],
    books: [],
    ledgerTotals: {
      readMinor() {
        return Promise.resolve(null);
      },
    },
    businesses: [],
    deadlines() {
      return [];
    },
    reminders: new MemoryReminderStore(),
    now: () => new Date(),
    leadDays: REMINDER_LEAD_DAYS,
    caller: { userId: "system", role: "owner", channel: "system" },
    ...overrides,
  };
}
