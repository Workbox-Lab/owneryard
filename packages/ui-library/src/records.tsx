import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";

import {
  LoadNotice,
  useFormatCents,
  useLibraryHost,
  useLoaded,
  type AuditFilters,
  type ReturnKind,
  type ReturnPayload,
} from "./host.js";
import { EXTRACTION_MIN_CONFIDENCE } from "./review-gate.js";
import { useAction } from "./use-action.js";

export const SlipViewer = defineComponent({
  name: "SlipViewer",
  description:
    "A slip image and the fields extracted from it. Loaded by document id.",
  props: z.object({
    document_id: z.string(),
    proposal_id: z.string().optional(),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const fire = useAction();
    const state = useLoaded(
      props.document_id,
      host.peekDocument?.(props.document_id),
      () => host.getDocument(props.document_id),
    );
    return (
      <article className="oy-card" data-component="SlipViewer">
        {state.status !== "ready" ? (
          <LoadNotice state={state} label={`document ${props.document_id}`} />
        ) : (
          <>
            <h3>Slip {state.data.document_id}</h3>
            {props.proposal_id !== undefined ? (
              <p className="oy-muted">Proposal {props.proposal_id}</p>
            ) : null}
            {state.data.image_url !== undefined ? (
              <img src={state.data.image_url} alt="Slip" />
            ) : null}
            <ul className="oy-timeline">
              {state.data.fields.map((field) => (
                <li key={field.name}>
                  <span>
                    {field.name}: {field.value}
                  </span>
                  <span className={badgeClass(field.confidence)}>
                    {badgeText(field.confidence)}
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              data-action="open-document"
              onClick={() =>
                fire(
                  "OpenDocument",
                  { documentId: props.document_id },
                  "Open document",
                )
              }
            >
              Open document
            </button>
          </>
        )}
      </article>
    );
  },
});

export const Vat201View = defineComponent({
  name: "Vat201View",
  description:
    "A VAT201 draft loaded by id: fields, blockers, due date, and export. Nothing is filed.",
  props: z.object({
    draft_id: z.string(),
  }),
  component: ({ props }) => (
    <ReturnView kind="VAT201" draftId={props.draft_id} title="VAT201 draft" />
  ),
});

export const Emp201View = defineComponent({
  name: "Emp201View",
  description:
    "An EMP201 draft loaded by id: totals, due date, and export. Nothing is filed.",
  props: z.object({
    draft_id: z.string(),
  }),
  component: ({ props }) => (
    <ReturnView kind="EMP201" draftId={props.draft_id} title="EMP201 draft" />
  ),
});

const auditFilters = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  actor: z.string().optional(),
  kind: z.string().optional(),
});

export const AuditTimeline = defineComponent({
  name: "AuditTimeline",
  description:
    "Audit events for an owner or accountant. Filters are loaded from the server.",
  props: z.object({
    filters: auditFilters.optional(),
  }),
  component: ({ props }) => {
    const host = useLibraryHost();
    const filters = cleanFilters(props.filters);
    const key = `${filters.from ?? ""}|${filters.to ?? ""}|${filters.actor ?? ""}|${filters.kind ?? ""}`;
    const state = useLoaded(key, host.peekAudit?.(filters), () =>
      host.getAudit(filters),
    );
    return (
      <section className="oy-card" data-component="AuditTimeline">
        <h3>Audit</h3>
        {state.status !== "ready" ? (
          <LoadNotice state={state} label="audit" />
        ) : state.data.events.length === 0 ? (
          <p className="oy-muted">No audit events.</p>
        ) : (
          <ol className="oy-timeline">
            {state.data.events.map((event) => (
              <li key={event.hash}>
                <time dateTime={event.at}>{event.at}</time>
                <span>
                  {event.kind} · {event.actor_id}
                </span>
                <code>{event.hash}</code>
              </li>
            ))}
          </ol>
        )}
      </section>
    );
  },
});

function ReturnView({
  kind,
  draftId,
  title,
}: {
  kind: ReturnKind;
  draftId: string;
  title: string;
}) {
  const host = useLibraryHost();
  const state = useLoaded(
    `${kind}:${draftId}`,
    host.peekReturn?.(kind, draftId),
    () => host.getReturn(kind, draftId),
  );
  return (
    <article className="oy-card" data-component={`${kind}View`}>
      {state.status !== "ready" ? (
        <LoadNotice state={state} label={`${title} ${draftId}`} />
      ) : (
        <ReturnBody kind={kind} title={title} draft={state.data} />
      )}
    </article>
  );
}

function ReturnBody({
  kind,
  title,
  draft,
}: {
  kind: ReturnKind;
  title: string;
  draft: ReturnPayload;
}) {
  const fire = useAction();
  const format = useFormatCents();
  return (
    <>
      <h3>{title}</h3>
      {draft.due !== undefined ? (
        <p className="oy-muted">Due {draft.due}</p>
      ) : null}
      <table className="oy-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {draft.fields.map((field) => (
            <tr key={field.id}>
              <td>{field.id}</td>
              <td>{format(field.amount_cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {draft.blockers.length > 0 ? (
        <ul className="oy-warnings">
          {draft.blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      ) : null}
      {draft.warnings.length > 0 ? (
        <ul className="oy-muted">
          {draft.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      <div className="oy-actions">
        <button
          type="button"
          data-action="export"
          onClick={() =>
            fire(
              "Export",
              { kind, id: draft.draft_id, format: "csv" },
              `Export ${kind}`,
            )
          }
        >
          Export CSV
        </button>
        <button
          type="button"
          data-action="export"
          onClick={() =>
            fire(
              "Export",
              { kind, id: draft.draft_id, format: "pdf" },
              `Export ${kind}`,
            )
          }
        >
          Export PDF
        </button>
      </div>
    </>
  );
}

function cleanFilters(
  filters:
    | {
        from?: string | undefined;
        to?: string | undefined;
        actor?: string | undefined;
        kind?: string | undefined;
      }
    | undefined,
): AuditFilters {
  const cleaned: AuditFilters = {};
  if (filters === undefined) {
    return cleaned;
  }
  if (filters.from !== undefined) {
    cleaned.from = filters.from;
  }
  if (filters.to !== undefined) {
    cleaned.to = filters.to;
  }
  if (filters.actor !== undefined) {
    cleaned.actor = filters.actor;
  }
  if (filters.kind !== undefined) {
    cleaned.kind = filters.kind;
  }
  return cleaned;
}

function badgeClass(confidence: number | undefined): string {
  if (confidence === undefined) {
    return "oy-badge";
  }
  return confidence >= EXTRACTION_MIN_CONFIDENCE
    ? "oy-badge oy-badge-ok"
    : "oy-badge oy-badge-check";
}

function badgeText(confidence: number | undefined): string {
  if (confidence === undefined) {
    return "No score";
  }
  return confidence >= EXTRACTION_MIN_CONFIDENCE ? "OK" : "Check";
}
