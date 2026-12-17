import type { ProposalPayload, ProposalWarning } from "../host.js";

/** The proposal body a tool result carries. Amounts stay in `preview`. */
export function proposalFromToolResult(result: {
  isError?: boolean | undefined;
  structuredContent?: unknown;
}): ProposalPayload | undefined {
  if (result.isError === true) {
    return undefined;
  }
  const body = record(result.structuredContent);
  if (body === undefined) {
    return undefined;
  }
  const proposalId = text(body.proposal_id);
  const kind = text(body.kind);
  const status = text(body.status);
  const preview = record(body.preview);
  if (
    proposalId === undefined ||
    kind === undefined ||
    status === undefined ||
    preview === undefined
  ) {
    return undefined;
  }
  const proposal: ProposalPayload = {
    proposal_id: proposalId,
    kind,
    status,
    preview,
  };
  const summary = text(body.summary);
  if (summary !== undefined) {
    proposal.summary = summary;
  }
  const hash = text(body.preview_hash);
  if (hash !== undefined) {
    proposal.preview_hash = hash;
  }
  if (typeof body.total_cents === "number") {
    proposal.total_cents = body.total_cents;
  }
  const warnings = warningList(body.warnings);
  if (warnings !== undefined) {
    proposal.warnings = warnings;
  }
  return proposal;
}

function warningList(value: unknown): ProposalWarning[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const warnings: ProposalWarning[] = [];
  for (const item of value) {
    const warning = record(item);
    const message = warning === undefined ? undefined : text(warning.message);
    if (warning === undefined || message === undefined) {
      continue;
    }
    const next: ProposalWarning = { message };
    const code = text(warning.code);
    const severity = text(warning.severity);
    if (code !== undefined) {
      next.code = code;
    }
    if (severity !== undefined) {
      next.severity = severity;
    }
    warnings.push(next);
  }
  return warnings;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) {
    return undefined;
  }
  return value;
}
