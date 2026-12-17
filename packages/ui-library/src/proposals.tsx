import { defineComponent, useStateField } from "@openuidev/react-lang";
import { useState } from "react";
import { z } from "zod";

import {
  LoadNotice,
  useCanApprove,
  useFormatCents,
  useLibraryHost,
  useLoaded,
  type ProposalPayload,
  type ProposalQuery,
} from "./host.js";
import { readCents } from "./money.js";
import { lineAmount, lineText, PreviewBody, readRows } from "./preview.js";
import {
  BULK_APPROVE_MIN_CONFIDENCE,
  bulkApproveBlocked,
} from "./review-gate.js";
import { useAction } from "./use-action.js";

export const ProposalCard = defineComponent({
  name: "ProposalCard",
  description:
    "A pending change. Pass only proposal_id. The card loads the canonical preview, warnings, and totals from the server. Never type amounts into this component.",
  props: z.object({
    proposal_id: z.string().describe("Proposal id"),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const state = useLoaded(
      props.proposal_id,
      host.peekProposal?.(props.proposal_id),
      () => host.getProposal(props.proposal_id),
    );
    return (
      <article
        className="oy-card"
        data-component="ProposalCard"
        data-proposal-id={props.proposal_id}
      >
        {state.status !== "ready" ? (
          <LoadNotice state={state} label={`proposal ${props.proposal_id}`} />
        ) : (
          <ProposalBody id={props.proposal_id} proposal={state.data} />
        )}
      </article>
    );
  },
});

export const ProposalList = defineComponent({
  name: "ProposalList",
  description:
    "A list of proposals loaded from the server. Filter with status or kind.",
  props: z.object({
    status: z.string().optional(),
    kind: z.string().optional(),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const format = useFormatCents();
    const query = proposalQuery(props);
    const key = `${query.status ?? ""}|${query.kind ?? ""}`;
    const state = useLoaded(key, host.peekProposals?.(query), () =>
      host.listProposals(query),
    );
    if (state.status !== "ready") {
      return (
        <section className="oy-card">
          <LoadNotice state={state} label="proposals" />
        </section>
      );
    }
    return (
      <section className="oy-card" data-component="ProposalList">
        <h3>Proposals</h3>
        {state.data.proposals.length === 0 ? (
          <p className="oy-muted">No proposals.</p>
        ) : (
          <ul className="oy-timeline">
            {state.data.proposals.map((item) => (
              <li key={item.proposal_id}>
                <span>
                  {item.proposal_id} · {item.kind} · {item.status}
                </span>
                <span>
                  {item.total_cents !== undefined
                    ? format(item.total_cents)
                    : "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  },
});

export const InvoicePreview = defineComponent({
  name: "InvoicePreview",
  description:
    "Tax-invoice layout for a proposal or a saved invoice. Totals are loaded from the server.",
  props: z.object({
    proposal_id: z.string().optional(),
    invoice_id: z.string().optional(),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const proposalId = props.proposal_id;
    const invoiceId = props.invoice_id;
    const key = proposalId ?? invoiceId ?? "";
    const state = useLoaded(
      key,
      proposalId !== undefined
        ? host.peekProposal?.(proposalId)
        : invoiceId !== undefined
          ? host.peekInvoice?.(invoiceId)
          : undefined,
      () => {
        if (proposalId !== undefined) {
          return host.getProposal(proposalId);
        }
        if (invoiceId !== undefined) {
          return host.getInvoice(invoiceId);
        }
        return Promise.reject(new Error("Pass proposal_id or invoice_id"));
      },
    );
    return (
      <article className="oy-card" data-component="InvoicePreview">
        {state.status !== "ready" ? (
          <LoadNotice state={state} label="invoice" />
        ) : (
          <InvoiceBody proposal={state.data} />
        )}
      </article>
    );
  },
});

type LineDraft = {
  description: string;
  quantity: string;
};

export const InvoiceEditor = defineComponent({
  name: "InvoiceEditor",
  description:
    "Edit invoice lines on a proposal. Amounts stay on the server. Submit sends @EditProposal.",
  props: z.object({
    proposal_id: z.string(),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const fire = useAction();
    const state = useLoaded(
      props.proposal_id,
      host.peekProposal?.(props.proposal_id),
      () => host.getProposal(props.proposal_id),
    );
    const drafts = draftsFrom(
      state.status === "ready" ? state.data : undefined,
    );
    const lines = useStateField<LineDraft[]>(
      `lines:${props.proposal_id}`,
      drafts,
    );
    if (state.status !== "ready") {
      return (
        <article className="oy-card">
          <LoadNotice state={state} label={`invoice ${props.proposal_id}`} />
        </article>
      );
    }
    return (
      <form
        className="oy-card"
        data-component="InvoiceEditor"
        onSubmit={(event) => {
          event.preventDefault();
          fire(
            "EditProposal",
            {
              proposalId: props.proposal_id,
              patch: {
                lines: lines.value.map((line) => ({
                  description: line.description,
                  quantity: line.quantity,
                })),
              },
            },
            "Edit proposal",
          );
        }}
      >
        <h3>Edit {props.proposal_id}</h3>
        <PreviewBody preview={state.data.preview} />
        {lines.value.map((line, index) => (
          <label key={index} className="oy-field">
            Line {index + 1}
            <input
              value={line.description}
              aria-label={`Description ${index + 1}`}
              onChange={(event) => {
                const next = lines.value.map((item, itemIndex) =>
                  itemIndex === index
                    ? { ...item, description: event.target.value }
                    : item,
                );
                lines.setValue(next);
              }}
            />
            <input
              value={line.quantity}
              inputMode="numeric"
              aria-label={`Quantity ${index + 1}`}
              onChange={(event) => {
                const next = lines.value.map((item, itemIndex) =>
                  itemIndex === index
                    ? { ...item, quantity: event.target.value }
                    : item,
                );
                lines.setValue(next);
              }}
            />
          </label>
        ))}
        <button type="submit" data-action="edit">
          Save edit
        </button>
      </form>
    );
  },
});

export const ReviewTable = defineComponent({
  name: "ReviewTable",
  description:
    "Review imported or categorised lines for a proposal. Bulk approve stays off while a line is below the confidence floor.",
  props: z.object({
    proposal_id: z.string(),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const format = useFormatCents();
    const fire = useAction();
    const canApprove = useCanApprove();
    const state = useLoaded(
      props.proposal_id,
      host.peekProposal?.(props.proposal_id),
      () => host.getProposal(props.proposal_id),
    );
    if (state.status !== "ready") {
      return (
        <article className="oy-card">
          <LoadNotice state={state} label={`review ${props.proposal_id}`} />
        </article>
      );
    }
    const lines = readRows(state.data.preview.lines);
    const blocked = bulkApproveBlocked(lines, state.data.warnings ?? []);
    return (
      <section className="oy-card" data-component="ReviewTable">
        <h3>Review {props.proposal_id}</h3>
        <table className="oy-table">
          <thead>
            <tr>
              <th>Line</th>
              <th>Amount</th>
              <th>Confidence</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={index}>
                <td>{lineText(line)}</td>
                <td>{lineAmount(line, format)}</td>
                <td>{confidenceLabel(line.confidence)}</td>
                <td>
                  {canApprove ? (
                    <button
                      type="button"
                      data-action="edit"
                      onClick={() =>
                        fire(
                          "EditProposal",
                          {
                            proposalId: props.proposal_id,
                            patch: { line_index: index },
                          },
                          "Fix line",
                        )
                      }
                    >
                      Fix
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {canApprove && blocked ? (
          <p className="oy-muted">
            Bulk approve is waiting on a line below{" "}
            {BULK_APPROVE_MIN_CONFIDENCE.toFixed(2)} confidence.
          </p>
        ) : null}
        {canApprove ? (
          <button
            type="button"
            data-action="approve"
            disabled={blocked}
            onClick={() =>
              fire(
                "Approve",
                { proposalId: props.proposal_id },
                "Approve proposal",
              )
            }
          >
            Approve all
          </button>
        ) : null}
      </section>
    );
  },
});

function ProposalBody({
  id,
  proposal,
}: {
  id: string;
  proposal: ProposalPayload;
}) {
  const fire = useAction();
  const format = useFormatCents();
  const canApprove = useCanApprove();
  const [reason, setReason] = useState("");
  const total = readCents(proposal.preview.total_cents) ?? proposal.total_cents;
  return (
    <>
      <header>
        <p className="oy-kicker">{proposal.kind}</p>
        <h3>{proposal.summary ?? id}</h3>
        <p className="oy-muted">{proposal.status}</p>
      </header>
      {total !== undefined ? (
        <p className="oy-total" data-testid="proposal-total">
          {format(total)}
        </p>
      ) : null}
      <PreviewBody preview={proposal.preview} />
      {proposal.warnings !== undefined && proposal.warnings.length > 0 ? (
        <ul className="oy-warnings">
          {proposal.warnings.map((warning) => (
            <li key={warning.message}>
              {warning.severity !== undefined ? `${warning.severity}: ` : null}
              {warning.message}
            </li>
          ))}
        </ul>
      ) : null}
      {proposal.preview_hash !== undefined ? (
        <p className="oy-hash">Preview {proposal.preview_hash}</p>
      ) : null}
      {canApprove ? (
        <div className="oy-actions">
          <button
            type="button"
            className="oy-button-approve"
            data-action="approve"
            onClick={() =>
              fire("Approve", { proposalId: id }, "Approve proposal")
            }
          >
            Approve
          </button>
          <button
            type="button"
            data-action="edit"
            onClick={() =>
              fire(
                "EditProposal",
                { proposalId: id, patch: {} },
                "Edit proposal",
              )
            }
          >
            Edit
          </button>
          <label className="oy-field">
            Reason
            <input
              name="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="oy-button-reject"
            data-action="reject"
            onClick={() => {
              const params: { proposalId: string; reason?: string } = {
                proposalId: id,
              };
              const trimmed = reason.trim();
              if (trimmed.length > 0) {
                params.reason = trimmed;
              }
              fire("Reject", params, "Reject proposal");
            }}
          >
            Reject
          </button>
        </div>
      ) : null}
    </>
  );
}

function InvoiceBody({ proposal }: { proposal: ProposalPayload }) {
  const preview = proposal.preview;
  const net = readCents(preview.net_cents);
  const tax = readCents(preview.tax_cents);
  const total = readCents(preview.total_cents);
  const dated = typeof preview.invoice_date === "string";
  const lined = readRows(preview.lines).length > 0;
  const addsUp =
    net !== undefined &&
    tax !== undefined &&
    total !== undefined &&
    net + tax === total;
  return (
    <>
      <h3>Invoice {proposal.proposal_id}</h3>
      <ul className="oy-ticks">
        <li>
          {dated
            ? "Date is on the preview"
            : "Date is missing from the preview"}
        </li>
        <li>
          {lined
            ? "Lines are on the preview"
            : "Lines are missing from the preview"}
        </li>
        <li>
          {addsUp
            ? "Net and tax add up to the total"
            : "Net and tax do not add up to the total"}
        </li>
      </ul>
      <PreviewBody preview={preview} />
    </>
  );
}

function proposalQuery(props: {
  status?: string | undefined;
  kind?: string | undefined;
}): ProposalQuery {
  const query: ProposalQuery = {};
  if (props.status !== undefined) {
    query.status = props.status;
  }
  if (props.kind !== undefined) {
    query.kind = props.kind;
  }
  return query;
}

function draftsFrom(proposal: ProposalPayload | undefined): LineDraft[] {
  if (proposal === undefined) {
    return [];
  }
  return readRows(proposal.preview.lines).map((line) => ({
    description: lineText(line),
    quantity: typeof line.quantity === "number" ? String(line.quantity) : "",
  }));
}

function confidenceLabel(value: unknown): string {
  if (typeof value !== "number") {
    return "—";
  }
  return value.toFixed(2);
}
