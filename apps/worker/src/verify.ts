import {
  ProposalError,
  type ProposalBook,
  type ProposalView,
} from "@tallyhand/core";

import type { JobDeps } from "./deps.js";

export type VerifyInput = {
  proposalId: string;
};

export type VerifyResult = {
  proposalId: string;
  status: ProposalView["status"];
  noop: boolean;
};

/**
 * Compares a committed proposal's minor-unit total with the ledger.
 * A match becomes verified. A difference becomes committed_with_mismatch.
 * This does not post again.
 */
export async function verifyCommit(
  input: VerifyInput,
  deps: JobDeps,
): Promise<VerifyResult> {
  const book = findBook(input.proposalId, deps);
  const current = book.get(input.proposalId);
  if (
    current.status === "verified" ||
    current.status === "committed_with_mismatch"
  ) {
    return { proposalId: current.id, status: current.status, noop: true };
  }
  if (current.status !== "committed" || current.committedLedgerRef === null) {
    throw new Error("Only a committed proposal can be verified");
  }
  const actual = await deps.ledgerTotals.readMinor(current.committedLedgerRef);
  const outcome = actual === current.totalMinor ? "match" : "mismatch";
  const next = await book.verify(input.proposalId, outcome, deps.caller);
  return { proposalId: next.id, status: next.status, noop: false };
}

function findBook(proposalId: string, deps: JobDeps): ProposalBook {
  for (const entry of deps.books) {
    try {
      entry.book.get(proposalId);
      return entry.book;
    } catch (error) {
      if (error instanceof ProposalError && error.code === "NOT_FOUND") {
        continue;
      }
      throw error;
    }
  }
  throw new Error("Proposal was not found");
}
