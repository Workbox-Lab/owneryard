import { createHash } from "node:crypto";

import { parseBankFile } from "@tallyhand/bank-import";
import {
  MemoryAuditLog,
  ProposalBook,
  type Caller,
  type CommitRequest,
  type LedgerCommitter,
} from "@tallyhand/core";
import { createScriptedLlm } from "@tallyhand/llm";
import { describe, expect, it } from "vitest";

import { JOB, MAX_MEDIA_BYTES } from "./constants.js";
import {
  emptyDeps,
  fromWebFetch,
  MemoryDocumentStore,
  type JobDeps,
  type MediaFetch,
  type ReminderRecord,
} from "./deps.js";
import { processJob } from "./process.js";
import { defaultJobOptions } from "./queue.js";

const owner: Caller = { userId: "owner", role: "owner", channel: "web" };

const statement = [
  "Date,Description,Amount",
  "2026-04-02,TRANSFER,10.00",
  "2026-04-03,FEE,1.00",
].join("\n");

const columnMap = {
  date: "Date",
  description: "Description",
  amount: "Amount",
};

function clock(start: string) {
  let current = new Date(start);
  return {
    now: () => current,
    set(iso: string) {
      current = new Date(iso);
    },
  };
}

function ledger() {
  const calls: CommitRequest[] = [];
  const port: LedgerCommitter = {
    commit(request) {
      calls.push(request);
      return Promise.resolve({ ledgerRef: `ledger-${request.reference}` });
    },
  };
  return { calls, port };
}

function bookAt(time: () => Date, commit = ledger()) {
  const book = new ProposalBook({
    committer: commit.port,
    audit: new MemoryAuditLog(),
    policy: () => ({
      writesPaused: false,
      staffApproveMaxMinor: 1_000_000n,
      twoPersonRule: false,
    }),
    now: time,
    expiryDays: 7,
  });
  return { book, commit };
}

async function proposal(
  book: ProposalBook,
  totalMinor: bigint,
): Promise<{ id: string; ledgerRef: string }> {
  const created = await book.create({
    businessId: "books",
    caller: owner,
    kind: "record_expense",
    input: {},
    ledgerPayload: {},
    preview: { totalMinor: totalMinor.toString() },
    totalMinor,
  });
  const approved = await book.approve(created.id, created.previewHash, owner);
  if (approved.status !== "committed") {
    throw new Error(approved.error);
  }
  return { id: created.id, ledgerRef: approved.ledgerRef };
}

const slip = {
  supplier: "Hardware",
  supplier_vat_no: null,
  date: "2026-03-02",
  total_cents: 11_500,
  vat_cents: 1_500,
  lines: [{ description: "Nails", total_cents: 11_500 }],
  doc_type: "till_slip" as const,
  category: null,
  confidence: {
    supplier: 0.95,
    supplier_vat_no: 0.95,
    date: 0.95,
    total_cents: 0.95,
    vat_cents: 0.4,
    lines: 0.95,
    doc_type: 0.95,
    category: 0.95,
  },
};

describe("worker jobs", () => {
  it("retries three times with exponential backoff", () => {
    expect(defaultJobOptions.attempts).toBe(3);
    expect(defaultJobOptions.backoff).toEqual({
      type: "exponential",
      delay: 1_000,
    });
  });

  it("downloads a document and stores its digest", async () => {
    const png = new Uint8Array([1, 2, 3, 4]);
    const seen: string[] = [];
    const deps = fetchDeps(async (url, init) => {
      seen.push(`${url} ${init?.headers?.authorization ?? ""}`);
      return {
        ok: true,
        status: 200,
        bytes: () => Promise.resolve(png),
      };
    });
    const saved = await processJob(
      JOB.media,
      {
        url: "https://files.example/slip.png",
        mime: "image/png",
        authorization: "token",
      },
      deps,
    );
    expect(seen).toEqual(["https://files.example/slip.png Bearer token"]);
    if (!("sha256" in saved)) {
      throw new Error("expected a download");
    }
    expect(saved.sha256).toBe(createHash("sha256").update(png).digest("hex"));
    expect(saved.next).toBe(JOB.extraction);
    expect(saved.mime).toBe("image/png");
    const stored = await deps.documents.get(saved.documentId);
    expect(stored?.bytes).toEqual(png);
  });

  it("rejects an unsupported type before downloading", async () => {
    const deps = fetchDeps(() => {
      throw new Error("fetch was called");
    });
    await expect(
      processJob(
        JOB.media,
        { url: "https://files.example/note.txt", mime: "text/plain" },
        deps,
      ),
    ).rejects.toThrow("Unsupported media type");
  });

  it("rejects media over 16 MB without reading the body", async () => {
    const deps = fetchDeps(async () => ({
      ok: true,
      status: 200,
      contentLength: MAX_MEDIA_BYTES + 1,
      bytes: () => Promise.reject(new Error("body was read")),
    }));
    await expect(
      processJob(
        JOB.media,
        { url: "https://files.example/big.png", mime: "image/png" },
        deps,
      ),
    ).rejects.toThrow("16 MB");
  });

  it("sends audio to transcription", async () => {
    const audio = new Uint8Array([9, 8, 7]);
    const deps = fetchDeps(async () => ({
      ok: true,
      status: 200,
      bytes: () => Promise.resolve(audio),
    }));
    deps.llm = createScriptedLlm({
      transcribe: () => ({ text: "invoice ten hours", language: "en" }),
    });
    const saved = await processJob(
      JOB.media,
      {
        url: "https://files.example/note.ogg",
        mime: "audio/ogg; codecs=opus",
      },
      deps,
    );
    if (!("next" in saved)) {
      throw new Error("expected a download");
    }
    expect(saved.next).toBe(JOB.transcribe);
    const transcript = await processJob(
      JOB.transcribe,
      { documentId: saved.documentId },
      deps,
    );
    if (!("text" in transcript)) {
      throw new Error("expected a transcript");
    }
    expect(transcript.text).toBe("invoice ten hours");
    expect(transcript.language).toBe("en");
  });

  it("extracts a stored slip and flags a low-confidence field", async () => {
    const deps = emptyDeps();
    const documentId = "doc-1";
    await deps.documents.put({
      documentId,
      bytes: new Uint8Array([1]),
      mime: "image/jpeg",
      sha256: "abc",
    });
    deps.llm = createScriptedLlm({
      extract: () => ({ value: slip, raw: slip }),
    });
    const extracted = await processJob(JOB.extraction, { documentId }, deps);
    if (!("slip" in extracted)) {
      throw new Error("expected a slip");
    }
    expect(extracted.slip.supplier).toBe("Hardware");
    expect(extracted.findings.map((finding) => finding.code)).toEqual([
      "LOW_CONFIDENCE",
    ]);
  });

  it("parses a statement and counts duplicates", async () => {
    const deps = emptyDeps();
    const first = await processJob(
      JOB.bankImport,
      { content: statement, accountKey: "bank", columnMap },
      deps,
    );
    if (!("parsed" in first)) {
      throw new Error("expected a parse");
    }
    expect(first).toMatchObject({
      parsed: 2,
      fresh: 2,
      duplicates: 0,
      balanceCheck: "unavailable",
    });
    const fingerprints = parseBankFile({
      content: statement,
      accountKey: "bank",
      columnMap,
    }).lines.map((line) => line.fingerprint);
    const second = await processJob(
      JOB.bankImport,
      {
        content: statement,
        accountKey: "bank",
        columnMap,
        seenFingerprints: fingerprints,
      },
      deps,
    );
    if (!("duplicates" in second)) {
      throw new Error("expected a parse");
    }
    expect(second.fresh).toBe(0);
    expect(second.duplicates).toBe(2);
  });

  it("expires a pending proposal and leaves a fresh one pending", async () => {
    const time = clock("2026-03-01T00:00:00.000Z");
    const { book } = bookAt(time.now);
    const older = await book.create({
      businessId: "books",
      caller: owner,
      kind: "record_expense",
      input: {},
      ledgerPayload: {},
      preview: {},
      totalMinor: 100n,
    });
    time.set("2026-03-08T00:00:00.000Z");
    const newer = await book.create({
      businessId: "books",
      caller: owner,
      kind: "record_expense",
      input: {},
      ledgerPayload: {},
      preview: {},
      totalMinor: 200n,
    });
    time.set("2026-03-09T00:00:00.000Z");
    const deps = emptyDeps({
      now: time.now,
      books: [{ businessId: "books", book }],
    });
    const result = await processJob(JOB.expiry, {}, deps);
    if (!("expiredIds" in result)) {
      throw new Error("expected expiry");
    }
    expect(result.expiredIds).toEqual([older.id]);
    expect(book.get(older.id).status).toBe("expired");
    expect(book.get(newer.id).status).toBe("pending");
  });

  it("verifies a matching commit and records a mismatch", async () => {
    const time = clock("2026-03-01T00:00:00.000Z");
    const { book, commit } = bookAt(time.now);
    const matched = await proposal(book, 10_000n);
    const differed = await proposal(book, 10_000n);
    const totals = new Map<string, bigint>([
      [matched.ledgerRef, 10_000n],
      [differed.ledgerRef, 9_999n],
    ]);
    const deps = emptyDeps({
      books: [{ businessId: "books", book }],
      ledgerTotals: {
        readMinor: (ledgerRef) =>
          Promise.resolve(totals.get(ledgerRef) ?? null),
      },
    });
    const commitsBefore = commit.calls.length;
    const ok = await processJob(JOB.verify, { proposalId: matched.id }, deps);
    const bad = await processJob(JOB.verify, { proposalId: differed.id }, deps);
    const again = await processJob(
      JOB.verify,
      { proposalId: matched.id },
      deps,
    );
    expect(ok).toMatchObject({ status: "verified", noop: false });
    expect(bad).toMatchObject({
      status: "committed_with_mismatch",
      noop: false,
    });
    expect(again).toMatchObject({ status: "verified", noop: true });
    expect(commit.calls).toHaveLength(commitsBefore);
  });

  it("records a draft reminder and does not send it or file a return", async () => {
    const sent: ReminderRecord[] = [];
    const filed: string[] = [];
    const deps = emptyDeps({
      now: () => new Date("2026-03-20T08:00:00.000Z"),
      leadDays: 7,
      businesses: [{ id: "books", profile: { open: true } }],
      deadlines(profile) {
        if (profile.open !== true) {
          return [];
        }
        return [
          { kind: "VAT201", due: "2026-03-25" },
          { kind: "EMP201", due: "2026-04-30" },
          { kind: "VAT201", due: "2026-03-01" },
        ];
      },
      messenger: {
        send(record) {
          sent.push(record);
          filed.push(record.kind);
          return Promise.reject(new Error("send was called"));
        },
      },
    });
    const first = await processJob(JOB.reminder, {}, deps);
    const second = await processJob(JOB.reminder, {}, deps);
    if (!("recorded" in first) || !("recorded" in second)) {
      throw new Error("expected reminders");
    }
    expect(first.recorded).toEqual([
      {
        businessId: "books",
        kind: "VAT201",
        due: "2026-03-25",
        recordedAt: "2026-03-20T08:00:00.000Z",
        delivered: false,
      },
    ]);
    expect(second.recorded).toEqual([]);
    expect(sent).toEqual([]);
    expect(filed).toEqual([]);
    expect(await deps.reminders.list()).toEqual(first.recorded);
  });

  it("rejects an unknown job", async () => {
    await expect(processJob("commit.file", {}, emptyDeps())).rejects.toThrow(
      "Unknown job",
    );
  });

  it("reads a content length from a web response", async () => {
    const fetchMedia = fromWebFetch(async () => {
      return new Response(new Uint8Array([9]), {
        status: 200,
        headers: { "content-length": "1" },
      });
    });
    const response = await fetchMedia("https://files.example/slip.png");
    expect(response.ok).toBe(true);
    expect(response.contentLength).toBe(1);
    expect(await response.bytes()).toEqual(new Uint8Array([9]));
  });
});

function fetchDeps(fetch: MediaFetch): JobDeps {
  return emptyDeps({
    fetch,
    documents: new MemoryDocumentStore(),
  });
}
