import { useEffect, useState, type FormEvent } from "react";

import {
  localApproveProposal,
  localCreateProposal,
  localListProposals,
  localReadAudit,
  type LocalAudit,
  type LocalProposal,
} from "./bridge";

/** Local books on this computer. Approvals stay on the loopback backend. */
export function LocalBooksPanel() {
  const [proposals, setProposals] = useState<LocalProposal[]>([]);
  const [audit, setAudit] = useState<LocalAudit | null>(null);
  const [amount, setAmount] = useState("100");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  async function refresh(): Promise<void> {
    const [listed, chain] = await Promise.all([
      localListProposals(),
      localReadAudit(),
    ]);
    setProposals(listed);
    setAudit(chain);
  }

  useEffect(() => {
    void refresh().catch((error: unknown) => {
      setNotice(message(error));
    });
  }, []);

  async function onCreate(event: FormEvent): Promise<void> {
    event.preventDefault();
    const totalMinor = Number(amount);
    if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
      setNotice("Enter a whole amount in minor units.");
      return;
    }
    setPending(true);
    setNotice("");
    try {
      await localCreateProposal("create_invoice", totalMinor);
      await refresh();
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function onApprove(proposal: LocalProposal): Promise<void> {
    setPending(true);
    setNotice("");
    try {
      await localApproveProposal(proposal.id, proposal.previewHash);
      await refresh();
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="stack">
      <h2>Local books</h2>
      <p>
        Proposals stay on this computer. Approving one records a local approval.
        It does not store an invoice or post to a ledger.
      </p>
      <form className="stack" onSubmit={(event) => void onCreate(event)}>
        <label htmlFor="local-amount">Amount in minor units</label>
        <input
          id="local-amount"
          name="amount"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        />
        <button type="submit" disabled={pending}>
          Create proposal
        </button>
      </form>
      {proposals.length === 0 ? <p>No local proposals yet.</p> : null}
      <ul className="stack">
        {proposals.map((proposal) => (
          <li key={proposal.id} className="profile">
            <span>
              {proposal.kind} · {proposal.formatted} · {statusLabel(proposal)}
            </span>
            {proposal.status === "pending" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  void onApprove(proposal);
                }}
              >
                Approve
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {audit !== null ? (
        <p>
          Audit chain {audit.chainValid ? "valid" : "broken"}
          {audit.kinds.length > 0 ? `: ${audit.kinds.join(", ")}` : ""}
        </p>
      ) : null}
      {notice.length > 0 ? (
        <p className="notice" role="alert">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

/** Distinguishes a local approval from a posted invoice. */
function statusLabel(proposal: LocalProposal): string {
  switch (proposal.status) {
    case "pending":
      return "pending";
    case "approved":
      return "locally approved";
    case "committed":
      return proposal.ledgerRef !== null
        ? `posted · ${proposal.ledgerRef}`
        : "posted";
    case "committed_with_mismatch":
      return "posted with mismatch";
    case "failed":
      return "failed";
    case "superseded":
      return "superseded";
    case "rejected":
      return "rejected";
    case "expired":
      return "expired";
    case "verified":
      return "verified";
    default:
      return proposal.status;
  }
}

function message(error: unknown): string {
  if (typeof error === "string" && error.length > 0) {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "The local books could not be opened";
}
