import { randomUUID, timingSafeEqual } from "node:crypto";

import { authorize, type ApproveResource, type Caller } from "./authorize.js";
import { previewHash, type AuditDraft, type AuditLog } from "./audit-chain.js";

export type BusinessPolicy = {
  writesPaused: boolean;
  staffApproveMaxMinor: bigint;
  twoPersonRule: boolean;
};

export type ProposalStatus =
  | "pending"
  | "approved"
  | "committed"
  | "committed_with_mismatch"
  | "failed"
  | "superseded"
  | "rejected"
  | "expired"
  | "verified";

export type CommitRequest = {
  proposalId: string;
  reference: string;
  kind: string;
  ledgerPayload: Record<string, unknown>;
};

export type CommitResult = {
  ledgerRef: string;
};

/** Narrow commit port. The ledger adapter itself is a later milestone. */
export type LedgerCommitter = {
  commit(request: CommitRequest): Promise<CommitResult>;
};

export type ProposalErrorCode =
  "CONFLICT" | "FORBIDDEN" | "NOT_FOUND" | "NOT_PENDING" | "NESTED";

export class ProposalError extends Error {
  readonly code: ProposalErrorCode;
  readonly status: number;

  constructor(code: ProposalErrorCode, status: number, message: string) {
    super(message);
    this.name = "ProposalError";
    this.code = code;
    this.status = status;
  }
}

type ChildDraft = {
  kind: string;
  input: Record<string, unknown>;
  ledgerPayload: Record<string, unknown>;
  preview: Record<string, unknown>;
  totalMinor: bigint;
};

export type CreateProposal = {
  businessId: string;
  caller: Caller;
  kind: string;
  input: Record<string, unknown>;
  ledgerPayload: Record<string, unknown>;
  preview: Record<string, unknown>;
  totalMinor: bigint;
  children?: readonly ChildDraft[];
};

export type ProposalView = {
  id: string;
  businessId: string;
  kind: string;
  version: number;
  parentId: string | null;
  status: ProposalStatus;
  createdByUserId: string;
  previewHash: string;
  totalMinor: bigint;
  reference: string;
  committedLedgerRef: string | null;
  error: string | null;
  childIds: readonly string[];
  expiresAt: string;
};

export type ProposalListItem = ProposalView & {
  channel: string;
};

export type ProposalDetail = ProposalListItem & {
  preview: Record<string, unknown>;
};

export type ProposalQuery = {
  businessId: string;
  status?: ProposalStatus;
  kind?: string;
  channel?: string;
};

export type ApproveResult =
  | {
      status: "committed";
      ledgerRef: string;
      reference: string;
      noop: boolean;
    }
  | { status: "failed"; error: string; noop: false };

type StoredProposal = {
  id: string;
  businessId: string;
  kind: string;
  version: number;
  parentId: string | null;
  childIds: string[];
  status: ProposalStatus;
  createdByUserId: string;
  channel: string;
  input: Record<string, unknown>;
  ledgerPayload: Record<string, unknown>;
  preview: Record<string, unknown>;
  previewHash: string;
  totalMinor: bigint;
  reference: string;
  committedLedgerRef: string | null;
  error: string | null;
  approvedBy: string | null;
  approvalChannel: string | null;
  expiresAt: Date;
};

const DAY_MS = 86_400_000;

/** `TH-` plus the first 12 hex characters of the proposal id. */
export function proposalReference(id: string): string {
  return `TH-${id.replaceAll("-", "").slice(0, 12)}`;
}

function hashesMatch(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  if (leftBytes.length !== rightBytes.length) {
    return false;
  }
  return timingSafeEqual(leftBytes, rightBytes);
}

function hasLedgerRef(
  proposal: StoredProposal,
): proposal is StoredProposal & { committedLedgerRef: string } {
  return (
    proposal.committedLedgerRef !== null &&
    (proposal.status === "committed" ||
      proposal.status === "verified" ||
      proposal.status === "committed_with_mismatch")
  );
}

/**
 * Proposal lifecycle for one process. Nothing is committed until approve.
 * Nested children commit in order on the parent's approval. A child failure
 * leaves the parent failed and does not commit what follows.
 */
export class ProposalBook {
  private readonly proposals = new Map<string, StoredProposal>();

  constructor(
    private readonly options: {
      committer: LedgerCommitter;
      audit: AuditLog;
      policy: (businessId: string) => BusinessPolicy;
      now?: () => Date;
      expiryDays?: number;
    },
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  async create(input: CreateProposal): Promise<ProposalView> {
    const decision = authorize(input.caller, "create_proposal");
    if (!decision.ok) {
      throw new ProposalError(
        "FORBIDDEN",
        403,
        "Not allowed to create a proposal",
      );
    }
    const parent = this.insert({
      businessId: input.businessId,
      caller: input.caller,
      kind: input.kind,
      input: input.input,
      ledgerPayload: input.ledgerPayload,
      preview: input.preview,
      totalMinor: input.totalMinor,
      parentId: null,
      version: 1,
    });
    const childIds: string[] = [];
    for (const child of input.children ?? []) {
      const created = this.insert({
        businessId: input.businessId,
        caller: input.caller,
        kind: child.kind,
        input: child.input,
        ledgerPayload: child.ledgerPayload,
        preview: child.preview,
        totalMinor: child.totalMinor,
        parentId: parent.id,
        version: 1,
      });
      childIds.push(created.id);
    }
    parent.childIds = childIds;
    await this.record(parent, "proposal.created", input.caller, {
      kind: parent.kind,
      version: parent.version,
      previewHash: parent.previewHash,
    });
    for (const childId of childIds) {
      const child = this.must(childId);
      await this.record(child, "proposal.created", input.caller, {
        kind: child.kind,
        version: child.version,
        previewHash: child.previewHash,
        parentId: parent.id,
      });
    }
    return this.view(parent);
  }

  async approve(
    proposalId: string,
    previewHashSeen: string,
    caller: Caller,
  ): Promise<ApproveResult> {
    const proposal = this.must(proposalId);
    if (proposal.parentId !== null) {
      throw new ProposalError(
        "NESTED",
        409,
        "Approve the parent proposal. That commits the nested proposals in order.",
      );
    }
    this.markExpired(proposal);
    if (hasLedgerRef(proposal)) {
      if (!hashesMatch(proposal.previewHash, previewHashSeen)) {
        throw new ProposalError(
          "CONFLICT",
          409,
          "Preview hash does not match. Reload the proposal and approve again.",
        );
      }
      return {
        status: "committed",
        ledgerRef: proposal.committedLedgerRef,
        reference: proposal.reference,
        noop: true,
      };
    }
    this.assertMutable(proposal, true);
    if (!hashesMatch(proposal.previewHash, previewHashSeen)) {
      throw new ProposalError(
        "CONFLICT",
        409,
        "Preview hash does not match. Reload the proposal and approve again.",
      );
    }
    const policy = this.options.policy(proposal.businessId);
    const resource: ApproveResource = {
      kind: proposal.kind,
      totalMinor: proposal.totalMinor,
      createdByUserId: proposal.createdByUserId,
      staffApproveMaxMinor: policy.staffApproveMaxMinor,
      twoPersonRule: policy.twoPersonRule,
    };
    const decision = authorize(caller, "approve_proposal", resource);
    if (!decision.ok) {
      throw new ProposalError(
        "FORBIDDEN",
        403,
        "Not allowed to approve this proposal",
      );
    }
    proposal.approvedBy = caller.userId;
    proposal.approvalChannel = caller.channel;
    await this.record(proposal, "proposal.approved", caller, {
      previewHash: proposal.previewHash,
      channel: caller.channel,
    });
    if (policy.writesPaused) {
      return this.fail(proposal, caller, "Writes are paused");
    }
    for (const childId of proposal.childIds) {
      const child = this.must(childId);
      const committed = await this.commitOne(child, caller);
      if (!committed.ok) {
        return this.fail(proposal, caller, committed.error);
      }
    }
    const committed = await this.commitOne(proposal, caller);
    if (!committed.ok) {
      return { status: "failed", error: committed.error, noop: false };
    }
    return {
      status: "committed",
      ledgerRef: committed.ledgerRef,
      reference: proposal.reference,
      noop: false,
    };
  }

  async verify(
    proposalId: string,
    outcome: "match" | "mismatch",
    caller: Caller,
  ): Promise<ProposalView> {
    const proposal = this.must(proposalId);
    if (proposal.status !== "committed") {
      throw new ProposalError(
        "NOT_PENDING",
        409,
        "Only a committed proposal can be verified",
      );
    }
    switch (outcome) {
      case "match":
        proposal.status = "verified";
        await this.record(proposal, "proposal.verified", caller, {
          ledgerRef: proposal.committedLedgerRef,
        });
        break;
      case "mismatch":
        proposal.status = "committed_with_mismatch";
        await this.record(proposal, "proposal.mismatch", caller, {
          ledgerRef: proposal.committedLedgerRef,
        });
        break;
      default: {
        const unexpected: never = outcome;
        throw new Error(`Unknown verify outcome: ${String(unexpected)}`);
      }
    }
    return this.view(proposal);
  }

  async reject(
    proposalId: string,
    caller: Caller,
    reason?: string,
  ): Promise<ProposalView> {
    const proposal = this.must(proposalId);
    this.markExpired(proposal);
    this.assertMutable(proposal, false);
    const decision = authorize(
      caller,
      "approve_proposal",
      this.resource(proposal),
    );
    if (!decision.ok) {
      throw new ProposalError(
        "FORBIDDEN",
        403,
        "Not allowed to reject this proposal",
      );
    }
    proposal.status = "rejected";
    await this.record(proposal, "proposal.rejected", caller, {
      kind: proposal.kind,
      ...(reason === undefined || reason.length === 0 ? {} : { reason }),
    });
    for (const childId of proposal.childIds) {
      const child = this.must(childId);
      if (child.status === "pending") {
        child.status = "rejected";
        await this.record(child, "proposal.rejected", caller, {
          kind: child.kind,
        });
      }
    }
    return this.view(proposal);
  }

  async update(
    proposalId: string,
    caller: Caller,
    patch: {
      input: Record<string, unknown>;
      ledgerPayload: Record<string, unknown>;
      preview: Record<string, unknown>;
      totalMinor: bigint;
    },
  ): Promise<ProposalView> {
    const current = this.must(proposalId);
    this.markExpired(current);
    this.assertMutable(current, false);
    const decision = authorize(caller, "create_proposal");
    if (!decision.ok) {
      throw new ProposalError(
        "FORBIDDEN",
        403,
        "Not allowed to update a proposal",
      );
    }
    current.status = "superseded";
    await this.record(current, "proposal.updated", caller, {
      version: current.version,
    });
    const next = this.insert({
      businessId: current.businessId,
      caller,
      createdByUserId: current.createdByUserId,
      kind: current.kind,
      input: patch.input,
      ledgerPayload: patch.ledgerPayload,
      preview: patch.preview,
      totalMinor: patch.totalMinor,
      parentId: current.parentId,
      version: current.version + 1,
    });
    const childIds: string[] = [];
    for (const childId of current.childIds) {
      const child = this.must(childId);
      if (child.status !== "pending") {
        continue;
      }
      child.status = "superseded";
      const copied = this.insert({
        businessId: child.businessId,
        caller,
        createdByUserId: child.createdByUserId,
        kind: child.kind,
        input: child.input,
        ledgerPayload: child.ledgerPayload,
        preview: child.preview,
        totalMinor: child.totalMinor,
        parentId: next.id,
        version: child.version + 1,
      });
      childIds.push(copied.id);
    }
    next.childIds = childIds;
    await this.record(next, "proposal.created", caller, {
      kind: next.kind,
      version: next.version,
      previewHash: next.previewHash,
      supersedes: current.id,
    });
    return this.view(next);
  }

  async expireDue(businessId: string): Promise<readonly string[]> {
    const expired: string[] = [];
    const now = this.now();
    for (const proposal of this.proposals.values()) {
      if (proposal.businessId !== businessId || proposal.status !== "pending") {
        continue;
      }
      if (proposal.expiresAt > now) {
        continue;
      }
      proposal.status = "expired";
      await this.options.audit.append(
        {
          businessId: proposal.businessId,
          actorType: "system",
          actorId: "system",
          channel: "system",
          kind: "proposal.expired",
          targetType: "proposal",
          targetId: proposal.id,
          data: { kind: proposal.kind },
        },
        now.toISOString(),
      );
      expired.push(proposal.id);
    }
    return expired;
  }

  get(proposalId: string): ProposalView {
    return this.view(this.must(proposalId));
  }

  /** Proposals for one business. This does not commit anything. */
  list(query: ProposalQuery): ProposalListItem[] {
    return [...this.proposals.values()]
      .filter((proposal) => proposal.businessId === query.businessId)
      .filter(
        (proposal) =>
          query.status === undefined || proposal.status === query.status,
      )
      .filter(
        (proposal) => query.kind === undefined || proposal.kind === query.kind,
      )
      .filter(
        (proposal) =>
          query.channel === undefined || proposal.channel === query.channel,
      )
      .map((proposal) => this.listItem(proposal));
  }

  /** The stored preview, for a read tool. This does not commit anything. */
  detail(proposalId: string): ProposalDetail {
    const proposal = this.must(proposalId);
    return {
      ...this.listItem(proposal),
      preview: proposal.preview,
    };
  }

  private listItem(proposal: StoredProposal): ProposalListItem {
    return { ...this.view(proposal), channel: proposal.channel };
  }

  private resource(proposal: StoredProposal): ApproveResource {
    const policy = this.options.policy(proposal.businessId);
    return {
      kind: proposal.kind,
      totalMinor: proposal.totalMinor,
      createdByUserId: proposal.createdByUserId,
      staffApproveMaxMinor: policy.staffApproveMaxMinor,
      twoPersonRule: policy.twoPersonRule,
    };
  }

  private insert(input: {
    businessId: string;
    caller: Caller;
    createdByUserId?: string;
    kind: string;
    input: Record<string, unknown>;
    ledgerPayload: Record<string, unknown>;
    preview: Record<string, unknown>;
    totalMinor: bigint;
    parentId: string | null;
    version: number;
  }): StoredProposal {
    if (typeof input.totalMinor !== "bigint") {
      throw new TypeError(
        "totalMinor must be an integer number of minor units",
      );
    }
    const id = randomUUID();
    const proposal: StoredProposal = {
      id,
      businessId: input.businessId,
      kind: input.kind,
      version: input.version,
      parentId: input.parentId,
      childIds: [],
      status: "pending",
      createdByUserId: input.createdByUserId ?? input.caller.userId,
      channel: input.caller.channel,
      input: input.input,
      ledgerPayload: input.ledgerPayload,
      preview: input.preview,
      previewHash: previewHash(input.preview),
      totalMinor: input.totalMinor,
      reference: proposalReference(id),
      committedLedgerRef: null,
      error: null,
      approvedBy: null,
      approvalChannel: null,
      expiresAt: new Date(
        this.now().getTime() + (this.options.expiryDays ?? 7) * DAY_MS,
      ),
    };
    this.proposals.set(id, proposal);
    return proposal;
  }

  private async commitOne(
    proposal: StoredProposal,
    caller: Caller,
  ): Promise<{ ok: true; ledgerRef: string } | { ok: false; error: string }> {
    if (hasLedgerRef(proposal)) {
      return { ok: true, ledgerRef: proposal.committedLedgerRef };
    }
    try {
      const result = await this.options.committer.commit({
        proposalId: proposal.id,
        reference: proposal.reference,
        kind: proposal.kind,
        ledgerPayload: proposal.ledgerPayload,
      });
      proposal.status = "committed";
      proposal.committedLedgerRef = result.ledgerRef;
      proposal.error = null;
      await this.record(proposal, "proposal.committed", caller, {
        reference: proposal.reference,
        ledgerRef: result.ledgerRef,
      });
      return { ok: true, ledgerRef: result.ledgerRef };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Commit failed";
      proposal.status = "failed";
      proposal.error = message;
      await this.record(proposal, "proposal.failed", caller, {
        error: message,
      });
      return { ok: false, error: message };
    }
  }

  private async fail(
    proposal: StoredProposal,
    caller: Caller,
    error: string,
  ): Promise<ApproveResult> {
    proposal.status = "failed";
    proposal.error = error;
    await this.record(proposal, "proposal.failed", caller, { error });
    return { status: "failed", error, noop: false };
  }

  private markExpired(proposal: StoredProposal): void {
    if (proposal.status === "pending" && proposal.expiresAt <= this.now()) {
      proposal.status = "expired";
    }
  }

  private assertMutable(proposal: StoredProposal, allowFailed: boolean): void {
    if (proposal.status === "pending") {
      return;
    }
    if (allowFailed && proposal.status === "failed") {
      return;
    }
    if (proposal.status === "expired") {
      throw new ProposalError("NOT_PENDING", 409, "Proposal has expired");
    }
    throw new ProposalError(
      "NOT_PENDING",
      409,
      `Proposal is ${proposal.status} and cannot be changed`,
    );
  }

  private must(proposalId: string): StoredProposal {
    const proposal = this.proposals.get(proposalId);
    if (proposal === undefined) {
      throw new ProposalError("NOT_FOUND", 404, "Proposal not found");
    }
    return proposal;
  }

  private async record(
    proposal: StoredProposal,
    kind: string,
    caller: Caller,
    data: Record<string, unknown>,
  ): Promise<void> {
    const draft: AuditDraft = {
      businessId: proposal.businessId,
      actorType: "user",
      actorId: caller.userId,
      channel: caller.channel,
      kind,
      targetType: "proposal",
      targetId: proposal.id,
      data,
    };
    await this.options.audit.append(draft, this.now().toISOString());
  }

  private view(proposal: StoredProposal): ProposalView {
    return {
      id: proposal.id,
      businessId: proposal.businessId,
      kind: proposal.kind,
      version: proposal.version,
      parentId: proposal.parentId,
      status: proposal.status,
      createdByUserId: proposal.createdByUserId,
      previewHash: proposal.previewHash,
      totalMinor: proposal.totalMinor,
      reference: proposal.reference,
      committedLedgerRef: proposal.committedLedgerRef,
      error: proposal.error,
      childIds: proposal.childIds,
      expiresAt: proposal.expiresAt.toISOString(),
    };
  }
}
