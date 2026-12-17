import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { decimalMinor, formatCents, type MoneyFormatter } from "./money.js";

export type ProposalWarning = {
  message: string;
  code?: string;
  severity?: string;
};

/** Canonical proposal body. Amounts come from `preview`, never from the model. */
export type ProposalPayload = {
  proposal_id: string;
  kind: string;
  status: string;
  preview: Record<string, unknown>;
  preview_hash?: string;
  total_cents?: number;
  summary?: string;
  channel?: string;
  warnings?: readonly ProposalWarning[];
};

export type ProposalListItem = {
  proposal_id: string;
  kind: string;
  status: string;
  channel?: string;
  total_cents?: number;
  preview_hash?: string;
};

export type ProposalListPayload = {
  proposals: readonly ProposalListItem[];
};

export type ProposalQuery = {
  status?: string;
  kind?: string;
};

export type DocumentField = {
  name: string;
  value: string;
  confidence?: number;
};

export type DocumentPayload = {
  document_id: string;
  fields: readonly DocumentField[];
  image_url?: string;
};

export type ReturnField = {
  id: string;
  amount_cents: number;
};

export type ReturnPayload = {
  draft_id: string;
  fields: readonly ReturnField[];
  blockers: readonly string[];
  warnings: readonly string[];
  due?: string;
};

export type AuditFilters = {
  from?: string;
  to?: string;
  actor?: string;
  kind?: string;
};

export type AuditEvent = {
  at: string;
  actor_id: string;
  kind: string;
  hash: string;
};

export type AuditPayload = {
  events: readonly AuditEvent[];
};

export type ReturnKind = "VAT201" | "EMP201";

/**
 * How components load server data. The default calls the HTTP paths the web
 * shell will serve. A host may peek a fixture so a gallery can render
 * without waiting for the network.
 */
export type LibraryHost = {
  getProposal(id: string): Promise<ProposalPayload>;
  listProposals(query: ProposalQuery): Promise<ProposalListPayload>;
  getInvoice(id: string): Promise<ProposalPayload>;
  getDocument(id: string): Promise<DocumentPayload>;
  getReturn(kind: ReturnKind, id: string): Promise<ReturnPayload>;
  getAudit(filters: AuditFilters): Promise<AuditPayload>;
  /** The active country pack's money formatter. */
  formatMoney: MoneyFormatter;
  /**
   * When false, approve, reject, edit, and bulk approve are not rendered.
   * Omitted means the caller may approve.
   */
  canApprove?: boolean;
  peekProposal?(id: string): ProposalPayload | undefined;
  peekProposals?(query: ProposalQuery): ProposalListPayload | undefined;
  peekInvoice?(id: string): ProposalPayload | undefined;
  peekDocument?(id: string): DocumentPayload | undefined;
  peekReturn?(kind: ReturnKind, id: string): ReturnPayload | undefined;
  peekAudit?(filters: AuditFilters): AuditPayload | undefined;
};

const HostContext = createContext<LibraryHost | undefined>(undefined);

export function LibraryHostProvider({
  host,
  children,
}: {
  host: LibraryHost;
  children: ReactNode;
}) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

export function useLibraryHost(): LibraryHost {
  return useContext(HostContext) ?? defaultLibraryHost;
}

/** False only for a caller who must not approve, such as an accountant. */
export function useCanApprove(): boolean {
  return useLibraryHost().canApprove !== false;
}

export function useFormatCents(): (cents: number) => string {
  const host = useLibraryHost();
  return (cents: number) => formatCents(cents, host.formatMoney);
}

export type LoadState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; message: string };

export function useLoaded<T>(
  key: string,
  peek: T | undefined,
  load: () => Promise<T>,
): LoadState<T> {
  const [state, setState] = useState<LoadState<T>>(() =>
    peek !== undefined
      ? { status: "ready", data: peek }
      : { status: "loading" },
  );
  const loadRef = useRef(load);
  const peekRef = useRef(peek);
  loadRef.current = load;
  peekRef.current = peek;
  useEffect(() => {
    const current = peekRef.current;
    if (current !== undefined) {
      setState({ status: "ready", data: current });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    loadRef.current().then(
      (data) => {
        if (!cancelled) {
          setState({ status: "ready", data });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({ status: "error", message: messageOf(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);
  return state;
}

export function LoadNotice({
  state,
  label,
}: {
  state: LoadState<unknown>;
  label: string;
}) {
  switch (state.status) {
    case "loading":
      return (
        <p className="oy-muted" aria-busy="true">
          Loading {label}
        </p>
      );
    case "error":
      return (
        <p className="oy-alert" role="alert">
          {state.message}
        </p>
      );
    case "ready":
      return null;
    default: {
      const unexpected: never = state;
      return unexpected;
    }
  }
}

export const defaultLibraryHost: LibraryHost = {
  async getProposal(id) {
    return parseProposal(
      await readJson(await fetch(proposalUrl(id)), `Proposal ${id}`),
    );
  },
  async listProposals(query) {
    return parseProposalList(
      await readJson(await fetch(listUrl(query)), "Proposals"),
    );
  },
  async getInvoice(id) {
    return parseInvoice(
      await readJson(
        await fetch(`/api/invoices/${encodeURIComponent(id)}`),
        `Invoice ${id}`,
      ),
    );
  },
  async getDocument(id) {
    return parseDocument(
      await readJson(
        await fetch(`/api/documents/${encodeURIComponent(id)}`),
        `Document ${id}`,
      ),
    );
  },
  async getReturn(kind, id) {
    return parseReturn(
      await readJson(
        await fetch(
          `/api/returns/${returnPath(kind)}/${encodeURIComponent(id)}`,
        ),
        `${kind} ${id}`,
      ),
    );
  },
  async getAudit(filters) {
    return parseAudit(await readJson(await fetch(auditUrl(filters)), "Audit"));
  },
  formatMoney: decimalMinor,
};

function proposalUrl(id: string): string {
  return `/api/proposals/${encodeURIComponent(id)}`;
}

function listUrl(query: ProposalQuery): string {
  const params = new URLSearchParams();
  if (query.status !== undefined) {
    params.set("status", query.status);
  }
  if (query.kind !== undefined) {
    params.set("kind", query.kind);
  }
  const search = params.toString();
  return search.length > 0 ? `/api/proposals?${search}` : "/api/proposals";
}

function returnPath(kind: ReturnKind): string {
  switch (kind) {
    case "VAT201":
      return "vat201";
    case "EMP201":
      return "emp201";
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

function auditUrl(filters: AuditFilters): string {
  const params = new URLSearchParams();
  if (filters.from !== undefined) {
    params.set("from", filters.from);
  }
  if (filters.to !== undefined) {
    params.set("to", filters.to);
  }
  if (filters.actor !== undefined) {
    params.set("actor", filters.actor);
  }
  if (filters.kind !== undefined) {
    params.set("kind", filters.kind);
  }
  const search = params.toString();
  return search.length > 0 ? `/api/audit?${search}` : "/api/audit";
}

async function readJson(response: Response, label: string): Promise<unknown> {
  if (!response.ok) {
    throw new Error(`${label} could not be loaded`);
  }
  return (await response.json()) as unknown;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return "Could not load";
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} was not an object`);
  }
  return value as Record<string, unknown>;
}

export function parseProposal(value: unknown): ProposalPayload {
  const body = asRecord(value, "Proposal");
  if (typeof body.proposal_id !== "string" || body.proposal_id.length === 0) {
    throw new Error("The server response omitted proposal_id");
  }
  const preview = asRecord(body.preview, "Proposal preview");
  const payload: ProposalPayload = {
    proposal_id: body.proposal_id,
    kind: typeof body.kind === "string" ? body.kind : "",
    status: typeof body.status === "string" ? body.status : "",
    preview,
  };
  if (typeof body.preview_hash === "string") {
    payload.preview_hash = body.preview_hash;
  }
  if (
    typeof body.total_cents === "number" &&
    Number.isSafeInteger(body.total_cents)
  ) {
    payload.total_cents = body.total_cents;
  }
  if (typeof body.summary === "string") {
    payload.summary = body.summary;
  }
  if (typeof body.channel === "string") {
    payload.channel = body.channel;
  }
  if (Array.isArray(body.warnings)) {
    payload.warnings = parseWarnings(body.warnings);
  }
  return payload;
}

export function parseProposalList(value: unknown): ProposalListPayload {
  const body = asRecord(value, "Proposal list");
  if (!Array.isArray(body.proposals)) {
    throw new Error("The server response omitted proposals");
  }
  return { proposals: body.proposals.map(parseListItem) };
}

export function parseInvoice(value: unknown): ProposalPayload {
  const body = asRecord(value, "Invoice");
  if (typeof body.proposal_id === "string") {
    return parseProposal(body);
  }
  if (typeof body.invoice_id !== "string") {
    throw new Error("The server response omitted invoice_id");
  }
  return parseProposal({ ...body, proposal_id: body.invoice_id });
}

export function parseDocument(value: unknown): DocumentPayload {
  const body = asRecord(value, "Document");
  if (typeof body.document_id !== "string" || body.document_id.length === 0) {
    throw new Error("The server response omitted document_id");
  }
  if (!Array.isArray(body.fields)) {
    throw new Error("The server response omitted fields");
  }
  const payload: DocumentPayload = {
    document_id: body.document_id,
    fields: body.fields.map(parseField),
  };
  if (typeof body.image_url === "string") {
    payload.image_url = body.image_url;
  }
  return payload;
}

export function parseReturn(value: unknown): ReturnPayload {
  const body = asRecord(value, "Return draft");
  if (typeof body.draft_id !== "string" || body.draft_id.length === 0) {
    throw new Error("The server response omitted draft_id");
  }
  if (!Array.isArray(body.fields)) {
    throw new Error("The server response omitted fields");
  }
  const payload: ReturnPayload = {
    draft_id: body.draft_id,
    fields: body.fields.map(parseReturnField),
    blockers: stringList(body.blockers),
    warnings: stringList(body.warnings),
  };
  if (typeof body.due === "string") {
    payload.due = body.due;
  }
  return payload;
}

export function parseAudit(value: unknown): AuditPayload {
  const body = asRecord(value, "Audit");
  if (!Array.isArray(body.events)) {
    throw new Error("The server response omitted events");
  }
  return {
    events: body.events.map((item) => {
      const event = asRecord(item, "Audit event");
      if (
        typeof event.at !== "string" ||
        typeof event.actor_id !== "string" ||
        typeof event.kind !== "string" ||
        typeof event.hash !== "string"
      ) {
        throw new Error("An audit event omitted a required field");
      }
      return {
        at: event.at,
        actor_id: event.actor_id,
        kind: event.kind,
        hash: event.hash,
      };
    }),
  };
}

function parseListItem(value: unknown): ProposalListItem {
  const row = asRecord(value, "Proposal");
  if (typeof row.proposal_id !== "string" || row.proposal_id.length === 0) {
    throw new Error("A proposal in the list omitted proposal_id");
  }
  const item: ProposalListItem = {
    proposal_id: row.proposal_id,
    kind: typeof row.kind === "string" ? row.kind : "",
    status: typeof row.status === "string" ? row.status : "",
  };
  if (typeof row.channel === "string") {
    item.channel = row.channel;
  }
  if (
    typeof row.total_cents === "number" &&
    Number.isSafeInteger(row.total_cents)
  ) {
    item.total_cents = row.total_cents;
  }
  if (typeof row.preview_hash === "string") {
    item.preview_hash = row.preview_hash;
  }
  return item;
}

function parseWarnings(value: readonly unknown[]): ProposalWarning[] {
  return value.map((item) => {
    const warning = asRecord(item, "Warning");
    if (typeof warning.message !== "string") {
      throw new Error("A warning omitted its message");
    }
    const parsed: ProposalWarning = { message: warning.message };
    if (typeof warning.code === "string") {
      parsed.code = warning.code;
    }
    if (typeof warning.severity === "string") {
      parsed.severity = warning.severity;
    }
    return parsed;
  });
}

function parseField(value: unknown): DocumentField {
  const field = asRecord(value, "Document field");
  if (typeof field.name !== "string" || typeof field.value !== "string") {
    throw new Error("A document field omitted its name or value");
  }
  const parsed: DocumentField = { name: field.name, value: field.value };
  if (typeof field.confidence === "number") {
    parsed.confidence = field.confidence;
  }
  return parsed;
}

function parseReturnField(value: unknown): ReturnField {
  const field = asRecord(value, "Return field");
  if (typeof field.id !== "string" || field.id.length === 0) {
    throw new Error("A return field omitted its id");
  }
  if (
    typeof field.amount_cents !== "number" ||
    !Number.isSafeInteger(field.amount_cents)
  ) {
    throw new Error(`Return field ${field.id} omitted an integer amount`);
  }
  return { id: field.id, amount_cents: field.amount_cents };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}
