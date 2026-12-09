import { formatZaMoney } from "@tallyhand/country-za/display";

import type {
  AuditEvent,
  AuditFilters,
  DocumentPayload,
  LibraryHost,
  ProposalListItem,
  ProposalPayload,
  ProposalQuery,
  ReturnPayload,
} from "./host.js";

/** Server preview total for proposal p_7Kq2. The model never types this. */
export const INVOICE_TOTAL_CENTS = 977_500;

const invoicePreview = {
  currency: "ZAR",
  invoice_date: "2026-03-10",
  due_date: "2026-04-09",
  net_cents: 850_000,
  tax_cents: 127_500,
  total_cents: INVOICE_TOTAL_CENTS,
  lines: [
    {
      description: "Consulting",
      quantity: 10,
      total_cents: INVOICE_TOTAL_CENTS,
    },
  ],
};

const invoice: ProposalPayload = {
  proposal_id: "p_7Kq2",
  kind: "create_invoice",
  status: "pending",
  summary: "Invoice for Acme (Pty) Ltd",
  preview_hash: "preview-hash-7kq2",
  total_cents: INVOICE_TOTAL_CENTS,
  warnings: [{ severity: "info", message: "Check the tax invoice title." }],
  preview: invoicePreview,
};

const editProposal: ProposalPayload = {
  proposal_id: "p_edit",
  kind: "create_invoice",
  status: "pending",
  summary: "Draft lines",
  total_cents: 20_000,
  preview: {
    total_cents: 20_000,
    lines: [{ description: "Design", quantity: 2, total_cents: 20_000 }],
  },
};

const reviewProposal: ProposalPayload = {
  proposal_id: "p_review",
  kind: "bank_import",
  status: "pending",
  summary: "Statement lines",
  preview: {
    lines: [
      { description: "Card payment", amount_cents: 12_000, confidence: 0.96 },
      { description: "Unknown debit", amount_cents: 4_400, confidence: 0.4 },
    ],
  },
};

const proposals: Record<string, ProposalPayload> = {
  p_7Kq2: invoice,
  p_edit: editProposal,
  p_review: reviewProposal,
};

const slip: DocumentPayload = {
  document_id: "doc_slip",
  image_url:
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120"><rect width="320" height="120" fill="#efe8dc"/><text x="16" y="48" font-size="16" fill="#1c1915">Slip</text></svg>',
    ),
  fields: [
    { name: "Supplier", value: "Acme", confidence: 0.93 },
    { name: "Date", value: "2026-03-10", confidence: 0.62 },
  ],
};

const vat: ReturnPayload = {
  draft_id: "vat_1",
  due: "2026-04-24",
  fields: [
    { id: "1", amount_cents: 115_000 },
    { id: "4", amount_cents: 15_000 },
  ],
  blockers: ["A line still needs a tax invoice."],
  warnings: [],
};

const emp: ReturnPayload = {
  draft_id: "emp_1",
  due: "2026-04-07",
  fields: [
    { id: "PAYE", amount_cents: 50_000 },
    { id: "UIF", amount_cents: 2_000 },
    { id: "SDL", amount_cents: 1_000 },
  ],
  blockers: [],
  warnings: ["Totals are the figures you typed."],
};

const events: readonly AuditEvent[] = [
  {
    at: "2026-03-10T09:00:00.000Z",
    actor_id: "owner",
    kind: "proposal.created",
    hash: "hash-created",
  },
  {
    at: "2026-03-11T09:00:00.000Z",
    actor_id: "owner",
    kind: "proposal.updated",
    hash: "hash-updated",
  },
];

function listItem(proposal: ProposalPayload): ProposalListItem {
  const item: ProposalListItem = {
    proposal_id: proposal.proposal_id,
    kind: proposal.kind,
    status: proposal.status,
  };
  if (proposal.total_cents !== undefined) {
    item.total_cents = proposal.total_cents;
  }
  if (proposal.channel !== undefined) {
    item.channel = proposal.channel;
  }
  if (proposal.preview_hash !== undefined) {
    item.preview_hash = proposal.preview_hash;
  }
  return item;
}

function matches(item: ProposalListItem, query: ProposalQuery): boolean {
  if (query.status !== undefined && item.status !== query.status) {
    return false;
  }
  if (query.kind !== undefined && item.kind !== query.kind) {
    return false;
  }
  return true;
}

function auditMatches(event: AuditEvent, filters: AuditFilters): boolean {
  const day = event.at.slice(0, 10);
  if (filters.from !== undefined && day < filters.from) {
    return false;
  }
  if (filters.to !== undefined && day > filters.to) {
    return false;
  }
  if (filters.actor !== undefined && event.actor_id !== filters.actor) {
    return false;
  }
  if (filters.kind !== undefined && event.kind !== filters.kind) {
    return false;
  }
  return true;
}

/** Fixture host for the gallery. Peek makes the first render already complete. */
export const galleryHost: LibraryHost = {
  async getProposal(id) {
    return required(proposals[id], `Proposal ${id}`);
  },
  peekProposal(id) {
    return proposals[id];
  },
  async listProposals(query) {
    return { proposals: listed(query) };
  },
  peekProposals(query) {
    return { proposals: listed(query) };
  },
  async getInvoice(id) {
    return required(id === "inv_1" ? invoice : undefined, `Invoice ${id}`);
  },
  peekInvoice(id) {
    return id === "inv_1" ? invoice : undefined;
  },
  async getDocument(id) {
    return required(
      id === slip.document_id ? slip : undefined,
      `Document ${id}`,
    );
  },
  peekDocument(id) {
    return id === slip.document_id ? slip : undefined;
  },
  async getReturn(kind, id) {
    return required(returnDraft(kind, id), `${kind} ${id}`);
  },
  peekReturn(kind, id) {
    return returnDraft(kind, id);
  },
  async getAudit(filters) {
    return { events: events.filter((event) => auditMatches(event, filters)) };
  },
  peekAudit(filters) {
    return { events: events.filter((event) => auditMatches(event, filters)) };
  },
  formatMoney: formatZaMoney,
};

function listed(query: ProposalQuery): ProposalListItem[] {
  return Object.values(proposals)
    .map(listItem)
    .filter((item) => matches(item, query));
}

function returnDraft(
  kind: "VAT201" | "EMP201",
  id: string,
): ReturnPayload | undefined {
  switch (kind) {
    case "VAT201":
      return id === vat.draft_id ? vat : undefined;
    case "EMP201":
      return id === emp.draft_id ? emp : undefined;
    default: {
      const unexpected: never = kind;
      throw new Error(String(unexpected));
    }
  }
}

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`${label} was not found`);
  }
  return value;
}
