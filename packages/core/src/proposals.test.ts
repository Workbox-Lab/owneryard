import { describe, expect, it } from "vitest";

import {
  chainValid,
  MemoryAuditLog,
  type ChainedAuditEvent,
} from "./audit-chain.js";
import { authorize, type Action, type Caller } from "./authorize.js";
import { canonicalJson } from "./canonical.js";
import {
  ProposalBook,
  ProposalError,
  proposalReference,
  type BusinessPolicy,
  type CommitRequest,
  type LedgerCommitter,
} from "./proposals.js";

const BUSINESS = "business-1";

function caller(role: Caller["role"], userId?: string): Caller {
  return { userId: userId ?? role, role, channel: "web" };
}

function policy(overrides?: Partial<BusinessPolicy>): BusinessPolicy {
  return {
    writesPaused: overrides?.writesPaused ?? false,
    staffApproveMaxMinor: overrides?.staffApproveMaxMinor ?? 1_000n,
    twoPersonRule: overrides?.twoPersonRule ?? false,
  };
}

function committer() {
  const calls: CommitRequest[] = [];
  let failKind: string | null = null;
  const port: LedgerCommitter = {
    async commit(request) {
      calls.push(request);
      if (request.kind === failKind) {
        throw new Error(`commit failed: ${request.kind}`);
      }
      return { ledgerRef: `ledger-${request.reference}` };
    },
  };
  return {
    calls,
    port,
    fail(kind: string | null) {
      failKind = kind;
    },
  };
}

function bookFor(
  ledger: ReturnType<typeof committer>,
  rules: BusinessPolicy = policy(),
  now = () => new Date("2026-03-01T00:00:00.000Z"),
) {
  const audit = new MemoryAuditLog();
  const book = new ProposalBook({
    committer: ledger.port,
    audit,
    policy: () => rules,
    now,
    expiryDays: 7,
  });
  return { book, audit };
}

const preview = { description: "hours", totalMinor: "100" };

describe("canonical json", () => {
  it("sorts object keys", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      '{"a":{"c":3,"d":2},"b":1}',
    );
  });
});

describe("authorize", () => {
  const resource = {
    kind: "create_invoice",
    totalMinor: 100n,
    createdByUserId: "staff",
    staffApproveMaxMinor: 1_000n,
    twoPersonRule: false,
  };

  it("refuses every write from an accountant", () => {
    const writes: readonly Action[] = [
      "create_proposal",
      "approve_proposal",
      "reconcile",
      "vat_filed",
      "period_lock",
      "settings",
      "tax_code_mapping",
      "team",
      "model_keys",
      "whatsapp_link_others",
    ];
    for (const action of writes) {
      expect(authorize(caller("accountant"), action, resource).ok, action).toBe(
        false,
      );
    }
    expect(authorize(caller("accountant"), "read").ok).toBe(true);
    expect(authorize(caller("accountant"), "audit_log").ok).toBe(true);
    expect(authorize(caller("accountant"), "notes").ok).toBe(true);
    expect(authorize(caller("accountant"), "export").ok).toBe(true);
  });

  it("refuses a staff approval above the minor-unit limit", () => {
    const decision = authorize(caller("staff"), "approve_proposal", {
      ...resource,
      totalMinor: 1_001n,
    });
    expect(decision).toEqual({ ok: false, code: "FORBIDDEN" });
  });

  it("lets the owner approve above the staff limit", () => {
    const decision = authorize(caller("owner"), "approve_proposal", {
      ...resource,
      totalMinor: 1_001n,
    });
    expect(decision.ok).toBe(true);
  });
});

describe("proposals", () => {
  it("stays pending and does not commit until approve", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("staff"),
      kind: "create_invoice",
      input: { hours: "10" },
      ledgerPayload: { reference: "draft" },
      preview,
      totalMinor: 100n,
    });
    expect(created.status).toBe("pending");
    expect(ledger.calls).toHaveLength(0);
    expect(created.reference).toBe(proposalReference(created.id));
  });

  it("rejects a stale preview hash with 409", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("owner"),
      kind: "create_invoice",
      input: {},
      ledgerPayload: {},
      preview,
      totalMinor: 100n,
    });
    await expect(
      book.approve(created.id, "stale-hash", caller("owner")),
    ).rejects.toMatchObject({
      name: "ProposalError",
      status: 409,
      code: "CONFLICT",
    });
    expect(ledger.calls).toHaveLength(0);
    expect(book.get(created.id).status).toBe("pending");
  });

  it("treats a second approve as a no-op with the same ledger ref", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("owner"),
      kind: "create_invoice",
      input: {},
      ledgerPayload: { line: "consulting" },
      preview,
      totalMinor: 100n,
    });
    const first = await book.approve(
      created.id,
      created.previewHash,
      caller("owner"),
    );
    const second = await book.approve(
      created.id,
      created.previewHash,
      caller("owner"),
    );
    expect(first).toMatchObject({
      status: "committed",
      noop: false,
      reference: created.reference,
    });
    expect(second).toEqual({ ...first, noop: true });
    expect(ledger.calls).toHaveLength(1);
    expect(ledger.calls[0]?.reference).toBe(created.reference);
  });

  it("forbids an accountant from creating or approving", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger);
    await expect(
      book.create({
        businessId: BUSINESS,
        caller: caller("accountant"),
        kind: "create_invoice",
        input: {},
        ledgerPayload: {},
        preview,
        totalMinor: 100n,
      }),
    ).rejects.toBeInstanceOf(ProposalError);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("owner"),
      kind: "create_invoice",
      input: {},
      ledgerPayload: {},
      preview,
      totalMinor: 100n,
    });
    await expect(
      book.approve(created.id, created.previewHash, caller("accountant")),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(ledger.calls).toHaveLength(0);
  });

  it("forbids staff above the limit and allows staff within it", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger, policy({ staffApproveMaxMinor: 1_000n }));
    const over = await book.create({
      businessId: BUSINESS,
      caller: caller("owner", "owner"),
      kind: "create_invoice",
      input: {},
      ledgerPayload: {},
      preview: { totalMinor: "1001" },
      totalMinor: 1_001n,
    });
    await expect(
      book.approve(over.id, over.previewHash, caller("staff", "staff-b")),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const under = await book.create({
      businessId: BUSINESS,
      caller: caller("staff", "staff-a"),
      kind: "record_expense",
      input: {},
      ledgerPayload: {},
      preview,
      totalMinor: 1_000n,
    });
    const approved = await book.approve(
      under.id,
      under.previewHash,
      caller("staff", "staff-b"),
    );
    expect(approved.status).toBe("committed");
    expect(ledger.calls).toHaveLength(1);
  });

  it("forbids staff from approving their own proposal when the two-person rule is on", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger, policy({ twoPersonRule: true }));
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("staff", "staff-a"),
      kind: "record_payment",
      input: {},
      ledgerPayload: {},
      preview,
      totalMinor: 100n,
    });
    await expect(
      book.approve(created.id, created.previewHash, caller("staff", "staff-a")),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const approved = await book.approve(
      created.id,
      created.previewHash,
      caller("staff", "staff-b"),
    );
    expect(approved.status).toBe("committed");
  });

  it("commits nested proposals in order and stops when a child fails", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("owner"),
      kind: "create_invoice",
      input: {},
      ledgerPayload: { invoice: true },
      preview,
      totalMinor: 100n,
      children: [
        {
          kind: "create_customer",
          input: { name: "Acme" },
          ledgerPayload: { name: "Acme" },
          preview: { totalMinor: "0" },
          totalMinor: 0n,
        },
      ],
    });
    expect(ledger.calls).toHaveLength(0);
    const childId = created.childIds[0];
    expect(childId).toBeDefined();
    await expect(
      book.approve(
        childId ?? "",
        book.get(childId ?? "").previewHash,
        caller("owner"),
      ),
    ).rejects.toMatchObject({ code: "NESTED" });

    ledger.fail("create_customer");
    const failed = await book.approve(
      created.id,
      created.previewHash,
      caller("owner"),
    );
    expect(failed).toMatchObject({ status: "failed" });
    expect(ledger.calls.map((call) => call.kind)).toEqual(["create_customer"]);
    expect(book.get(created.id).status).toBe("failed");

    ledger.fail(null);
    const retried = await book.approve(
      created.id,
      created.previewHash,
      caller("owner"),
    );
    expect(retried.status).toBe("committed");
    expect(ledger.calls.map((call) => call.kind)).toEqual([
      "create_customer",
      "create_customer",
      "create_invoice",
    ]);
  });

  it("does not commit while writes are paused", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger, policy({ writesPaused: true }));
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("owner"),
      kind: "create_invoice",
      input: {},
      ledgerPayload: {},
      preview,
      totalMinor: 100n,
    });
    const result = await book.approve(
      created.id,
      created.previewHash,
      caller("owner"),
    );
    expect(result).toMatchObject({
      status: "failed",
      error: "Writes are paused",
    });
    expect(ledger.calls).toHaveLength(0);
  });

  it("keeps a valid audit chain and notices tampering", async () => {
    const ledger = committer();
    const { book, audit } = bookFor(ledger);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("owner"),
      kind: "categorise_batch",
      input: {},
      ledgerPayload: {},
      preview,
      totalMinor: 100n,
    });
    await book.approve(created.id, created.previewHash, caller("owner"));
    const log = audit.read(BUSINESS);
    expect(log.chainValid).toBe(true);
    expect(log.events.map((event) => event.body.kind)).toEqual([
      "proposal.created",
      "proposal.approved",
      "proposal.committed",
    ]);
    const tampered: ChainedAuditEvent[] = log.events.map((event, index) =>
      index === 0
        ? { ...event, body: { ...event.body, data: { tampered: true } } }
        : event,
    );
    expect(chainValid(tampered)).toBe(false);
  });

  it("lists and reads a proposal without committing it", async () => {
    const ledger = committer();
    const { book } = bookFor(ledger);
    const created = await book.create({
      businessId: BUSINESS,
      caller: caller("staff"),
      kind: "create_invoice",
      input: { hours: "10" },
      ledgerPayload: { reference: "draft" },
      preview,
      totalMinor: 100n,
    });
    const listed = book.list({
      businessId: BUSINESS,
      status: "pending",
      kind: "create_invoice",
      channel: "web",
    });
    expect(listed.map((item) => item.id)).toEqual([created.id]);
    expect(book.list({ businessId: BUSINESS, kind: "record_expense" })).toEqual(
      [],
    );
    expect(book.detail(created.id).preview).toEqual(preview);
    expect(ledger.calls).toHaveLength(0);
  });
});
