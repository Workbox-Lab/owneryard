import { runAgent, type AgentRequest } from "@tallyhand/agent";
import {
  ProposalError,
  type ProposalDetail,
  type ProposalListItem,
  type ProposalStatus,
} from "@tallyhand/core";
import type { ProviderKind } from "@tallyhand/llm";

import {
  bindCaller,
  ensureOwner,
  publicSettings,
  readSession,
  type AgentApprovalMode,
  type ModelFields,
  type SessionUser,
  type TeamRole,
  type WebApp,
} from "./runtime.js";

/** Chat. The signed-in user is the MCP caller. The model does not approve. */
export async function postChat(
  app: WebApp,
  request: Request,
  library: AgentRequest["library"],
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const message = body.message;
  if (typeof message !== "string" || message.trim().length === 0) {
    return json({ error: "message is required" }, 400);
  }
  const turn = await runAgent({
    client: app.client,
    llm: app.llm,
    library,
    message: message.trim(),
  });
  return json({
    status: turn.status,
    lang: turn.lang,
    proposal_ids: turn.proposalIds,
  });
}

/** Pending and other proposals for the inbox. */
export async function getProposals(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const url = new URL(request.url);
  const status = proposalStatus(url.searchParams.get("status"));
  if (status === "bad") {
    return json({ error: "Unknown status" }, 400);
  }
  const kind = url.searchParams.get("kind");
  const items = app.ctx.proposals.list({
    businessId: app.ctx.businessId,
    ...(status !== undefined ? { status } : {}),
    ...(kind !== null && kind.length > 0 ? { kind } : {}),
  });
  return json({ proposals: items.map(listItem) });
}

/** One proposal, including the canonical preview. */
export async function getProposal(
  app: WebApp,
  request: Request,
  id: string,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  try {
    return json(proposalPayload(app.ctx.proposals.detail(id)));
  } catch (error) {
    return proposalFailure(error);
  }
}

/** Approve with the preview hash the server stored. */
export async function postApprove(
  app: WebApp,
  request: Request,
  id: string,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const hash = body.preview_hash;
  if (typeof hash !== "string" || hash.length === 0) {
    return json({ error: "preview_hash is required" }, 400);
  }
  try {
    const result = await app.ctx.proposals.approve(id, hash, app.ctx.caller);
    return json(result);
  } catch (error) {
    return proposalFailure(error);
  }
}

/** Reject a pending proposal. */
export async function postReject(
  app: WebApp,
  request: Request,
  id: string,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const reason = typeof body.reason === "string" ? body.reason : undefined;
  try {
    const view =
      reason === undefined
        ? await app.ctx.proposals.reject(id, app.ctx.caller)
        : await app.ctx.proposals.reject(id, app.ctx.caller, reason);
    return json({ proposal_id: view.id, status: view.status });
  } catch (error) {
    return proposalFailure(error);
  }
}

/**
 * Browser Query() proxy. Only tools marked read-only are forwarded.
 * Anything else is refused and written to the audit log.
 */
export async function postProxy(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const name = body.name;
  if (typeof name !== "string" || name.length === 0) {
    return json({ error: "name is required" }, 400);
  }
  const args = body.arguments ?? {};
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    return json({ error: "arguments must be an object" }, 400);
  }
  const listed = await app.client.listTools();
  const tool = listed.tools.find((item) => item.name === name);
  if (tool?.annotations?.readOnlyHint !== true) {
    await app.ctx.audit.append(
      {
        businessId: app.ctx.businessId,
        actorType: "user",
        actorId: user.id,
        channel: "web",
        kind: "mcp.denied",
        targetType: "tool",
        targetId: name,
        data: { name },
      },
      new Date().toISOString(),
    );
    return json({ error: "Not a read tool" }, 403);
  }
  const result = await app.client.callTool({
    name,
    arguments: args as Record<string, unknown>,
  });
  return json({
    is_error: result.isError === true,
    structured: result.structuredContent ?? null,
  });
}

/** Ledger, model, and team settings. Secrets are not returned. */
export async function getSettings(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  return json(publicSettings(app));
}

/** Saves ledger, model, and team settings. A new API key is write-only. */
export async function putSettings(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  if (body.ledger !== undefined) {
    const ledger = record(body.ledger);
    if (ledger instanceof Response) {
      return ledger;
    }
    if (typeof ledger.baseUrl === "string") {
      app.settings.ledgerBaseUrl = ledger.baseUrl;
    }
    if (typeof ledger.apiKey === "string") {
      app.settings.ledgerApiKey = ledger.apiKey;
    }
  }
  if (body.models !== undefined) {
    const models = record(body.models);
    if (models instanceof Response) {
      return models;
    }
    const chat = modelFields(models.chat);
    if (chat instanceof Response) {
      return chat;
    }
    const vision = modelFields(models.vision);
    if (vision instanceof Response) {
      return vision;
    }
    if (chat !== undefined) {
      app.settings.chat = chat;
    }
    if (vision !== undefined) {
      app.settings.vision = vision;
    }
  }
  if (body.team !== undefined) {
    const team = teamOf(body.team);
    if (team instanceof Response) {
      return team;
    }
    app.settings.team = team;
  }
  if (body.agent_approval_mode !== undefined) {
    const mode = approvalMode(body.agent_approval_mode);
    if (mode instanceof Response) {
      return mode;
    }
    app.agentApprovalMode = mode;
  }
  return json(publicSettings(app));
}

/** Who is signed in, for the shell. */
export async function getSessionInfo(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const user = await requireUser(app, request);
  if (user instanceof Response) {
    return user;
  }
  const member = app.settings.team.find((item) => item.email === user.email);
  return json({
    email: user.email,
    role: member?.role ?? "owner",
  });
}

async function requireUser(
  app: WebApp,
  request: Request,
): Promise<SessionUser | Response> {
  const user = await readSession(app, request);
  if (user === undefined) {
    return json({ error: "Sign in required" }, 401);
  }
  ensureOwner(app, user);
  bindCaller(app, user);
  return user;
}

function proposalPayload(detail: ProposalDetail): Record<string, unknown> {
  return {
    ...listItem(detail),
    preview: detail.preview,
  };
}

function listItem(item: ProposalListItem): Record<string, unknown> {
  const cents = centsOf(item.totalMinor);
  return {
    proposal_id: item.id,
    kind: item.kind,
    status: item.status,
    channel: item.channel,
    preview_hash: item.previewHash,
    ...(cents !== undefined ? { total_cents: cents } : {}),
  };
}

function centsOf(minor: bigint): number | undefined {
  if (
    minor > BigInt(Number.MAX_SAFE_INTEGER) ||
    minor < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    return undefined;
  }
  return Number(minor);
}

function proposalStatus(
  value: string | null,
): ProposalStatus | undefined | "bad" {
  if (value === null || value.length === 0) {
    return undefined;
  }
  switch (value) {
    case "pending":
    case "approved":
    case "committed":
    case "committed_with_mismatch":
    case "failed":
    case "superseded":
    case "rejected":
    case "expired":
    case "verified":
      return value;
    default:
      return "bad";
  }
}

function proposalFailure(error: unknown): Response {
  if (error instanceof ProposalError) {
    return json({ error: error.message, code: error.code }, error.status);
  }
  const message = error instanceof Error ? error.message : "Request failed";
  return json({ error: message }, 500);
}

function modelFields(value: unknown): ModelFields | undefined | Response {
  if (value === undefined) {
    return undefined;
  }
  const body = record(value);
  if (body instanceof Response) {
    return body;
  }
  const provider = providerOf(body.provider);
  if (provider === undefined) {
    return json({ error: "Unknown model provider" }, 400);
  }
  if (typeof body.baseUrl !== "string" || typeof body.model !== "string") {
    return json({ error: "Model route needs a base URL and a model id" }, 400);
  }
  return { provider, baseUrl: body.baseUrl, model: body.model };
}

function providerOf(value: unknown): ProviderKind | undefined {
  switch (value) {
    case "openai-compatible":
    case "anthropic":
    case "ollama":
      return value;
    default:
      return undefined;
  }
}

function teamOf(
  value: unknown,
): { email: string; role: TeamRole }[] | Response {
  if (!Array.isArray(value)) {
    return json({ error: "team must be a list" }, 400);
  }
  const members: { email: string; role: TeamRole }[] = [];
  for (const item of value) {
    const body = record(item);
    if (body instanceof Response) {
      return body;
    }
    const role = roleOf(body.role);
    if (
      typeof body.email !== "string" ||
      body.email.length === 0 ||
      role === undefined
    ) {
      return json({ error: "Each team member needs an email and a role" }, 400);
    }
    members.push({ email: body.email, role });
  }
  return members;
}

function approvalMode(value: unknown): AgentApprovalMode | Response {
  switch (value) {
    case "out_of_band":
    case "elicitation":
    case "mcp_app":
      return value;
    default:
      return json(
        {
          error:
            "agent_approval_mode must be out_of_band, elicitation, or mcp_app",
        },
        400,
      );
  }
}

function roleOf(value: unknown): TeamRole | undefined {
  switch (value) {
    case "owner":
    case "staff":
    case "accountant":
      return value;
    default:
      return undefined;
  }
}

async function readBody(
  request: Request,
): Promise<Record<string, unknown> | Response> {
  try {
    return record(await request.json());
  } catch {
    return json({ error: "JSON body required" }, 400);
  }
}

function record(value: unknown): Record<string, unknown> | Response {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return json({ error: "JSON object required" }, 400);
  }
  return value as Record<string, unknown>;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}
