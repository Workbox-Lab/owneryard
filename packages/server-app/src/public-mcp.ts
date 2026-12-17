import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";
import {
  buildServer,
  runTool,
  type CallerContext,
} from "@tallyhand/mcp-server";
import * as z from "zod";

import type { AgentApprovalMode, WebApp } from "./runtime.js";

const approveInput = z.object({
  proposal_id: z.string().min(1),
  preview_hash: z.string().min(1),
});

/**
 * Tools an external agent may see. `approve_proposal` stays off the list
 * until the business chooses in-agent approval. The tool implementations
 * themselves are unchanged.
 */
export function externalMcpServer(
  ctx: CallerContext,
  mode: AgentApprovalMode,
): McpServer {
  const server = buildServer(ctx);
  switch (mode) {
    case "out_of_band":
      return server;
    case "elicitation":
    case "mcp_app":
      server.registerTool(
        "approve_proposal",
        {
          description:
            "Approve a proposal and post it. Listed only when this business allows in-agent approval.",
          inputSchema: approveInput,
        },
        async (args) => runTool(ctx, "approve_proposal", args),
      );
      return server;
    default: {
      const unexpected: never = mode;
      throw new Error(`Unknown approval mode ${String(unexpected)}`);
    }
  }
}

const publicHandlers = new WeakMap<
  WebApp,
  (request: Request) => Promise<Response>
>();

/**
 * Public MCP endpoint. A missing token is a 401 whose WWW-Authenticate
 * header points at the protected-resource metadata. A valid token's audience
 * is the configured resource, which is MCP_PUBLIC_URL when that is set.
 * The handler is reused so a session started on one request is still there
 * for the next.
 */
export function handlePublicMcp(
  app: WebApp,
): (request: Request) => Promise<Response> {
  const existing = publicHandlers.get(app);
  if (existing !== undefined) {
    return existing;
  }
  const handler = createMcpHandler((request) => {
    const token = request.authInfo?.token;
    if (token === undefined) {
      throw new Error("Missing session");
    }
    return externalMcpServer(app.ctx, app.agentApprovalMode);
  });
  const gate = requireMcpAuth(
    app.auth,
    (request, claims) => {
      const subject = typeof claims.sub === "string" ? claims.sub : "mcp";
      app.ctx.caller = { userId: subject, role: "owner", channel: "mcp" };
      return handler.fetch(request, {
        authInfo: {
          token: bearer(request) ?? subject,
          clientId: typeof claims.azp === "string" ? claims.azp : subject,
          scopes:
            typeof claims.scope === "string"
              ? claims.scope.split(" ").filter((scope) => scope.length > 0)
              : [],
        },
      });
    },
    { resource: app.mcpResource },
  );
  publicHandlers.set(app, gate);
  return gate;
}

/** RFC 9728 metadata. The plugin lists the authorization server. */
export function handleProtectedResourceMetadata(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const forwarded = new URL(url.pathname + url.search, app.baseURL);
  return app.auth.handler(new Request(forwarded, { method: request.method }));
}

function bearer(request: Request): string | undefined {
  const header = request.headers.get("authorization");
  if (header === null) {
    return undefined;
  }
  const match = /^Bearer\s+(\S+)$/.exec(header);
  return match?.[1] ?? undefined;
}
