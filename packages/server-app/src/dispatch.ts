import type { AgentRequest } from "@tallyhand/agent";

import { getHealth } from "./health.js";
import {
  getProposal,
  getProposals,
  getSessionInfo,
  getSettings,
  postApprove,
  postChat,
  postProxy,
  postReject,
  putSettings,
} from "./http.js";
import type { WebApp } from "./runtime.js";
import {
  getAudit,
  getDocument,
  getReturn,
  getTaxCodes,
  getTools,
  postBankImport,
  postEmp201,
  postSlip,
  postVat201,
} from "./screens.js";

/**
 * Every HTTP API route. Next mounts this on `/api`. A later local process
 * can listen with the same function. Unknown paths are 404. The wrong
 * method on a known path is 405.
 */
export async function handleApi(
  app: WebApp,
  request: Request,
  library?: AgentRequest["library"],
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/api/health") {
    return request.method === "GET" ? getHealth() : methodNotAllowed();
  }
  if (path === "/api/auth" || path.startsWith("/api/auth/")) {
    return handleAuth(app, request);
  }
  if (path === "/api/chat") {
    if (request.method !== "POST") {
      return methodNotAllowed();
    }
    return postChat(app, request, library ?? (await loadLibrary()));
  }
  if (path === "/api/proposals") {
    return request.method === "GET"
      ? getProposals(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/mcp-proxy") {
    return request.method === "POST"
      ? postProxy(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/settings") {
    switch (request.method) {
      case "GET":
        return getSettings(app, request);
      case "PUT":
        return putSettings(app, request);
      default:
        return methodNotAllowed();
    }
  }
  if (path === "/api/session") {
    return request.method === "GET"
      ? getSessionInfo(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/slips") {
    return request.method === "POST"
      ? postSlip(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/bank-imports") {
    return request.method === "POST"
      ? postBankImport(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/returns/vat201") {
    return request.method === "POST"
      ? postVat201(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/returns/emp201") {
    return request.method === "POST"
      ? postEmp201(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/audit") {
    return request.method === "GET"
      ? getAudit(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/tools") {
    return request.method === "GET"
      ? getTools(app, request)
      : methodNotAllowed();
  }
  if (path === "/api/tax-codes") {
    return request.method === "GET"
      ? getTaxCodes(app, request)
      : methodNotAllowed();
  }

  const approve = /^\/api\/proposals\/([^/]+)\/approve$/.exec(path);
  if (approve !== null) {
    return request.method === "POST"
      ? postApprove(app, request, decode(approve[1]))
      : methodNotAllowed();
  }
  const reject = /^\/api\/proposals\/([^/]+)\/reject$/.exec(path);
  if (reject !== null) {
    return request.method === "POST"
      ? postReject(app, request, decode(reject[1]))
      : methodNotAllowed();
  }
  const proposal = /^\/api\/proposals\/([^/]+)$/.exec(path);
  if (proposal !== null) {
    return request.method === "GET"
      ? getProposal(app, request, decode(proposal[1]))
      : methodNotAllowed();
  }
  const document = /^\/api\/documents\/([^/]+)$/.exec(path);
  if (document !== null) {
    return request.method === "GET"
      ? getDocument(app, request, decode(document[1]))
      : methodNotAllowed();
  }
  const vat = /^\/api\/returns\/vat201\/([^/]+)$/.exec(path);
  if (vat !== null) {
    return request.method === "GET"
      ? getReturn(app, request, "VAT201", decode(vat[1]))
      : methodNotAllowed();
  }
  const emp = /^\/api\/returns\/emp201\/([^/]+)$/.exec(path);
  if (emp !== null) {
    return request.method === "GET"
      ? getReturn(app, request, "EMP201", decode(emp[1]))
      : methodNotAllowed();
  }
  return Response.json({ error: "Not found" }, { status: 404 });
}

/**
 * Loads the component library in Node.
 * A static import would pull React hooks into this module's load.
 */
async function loadLibrary(): Promise<AgentRequest["library"]> {
  const specifier = "@tallyhand/ui-library";
  const load = new Function("specifier", "return import(specifier)") as (
    name: string,
  ) => Promise<{ tallyhandLibrary: AgentRequest["library"] }>;
  const loaded = await load(specifier);
  return loaded.tallyhandLibrary;
}

async function handleAuth(app: WebApp, request: Request): Promise<Response> {
  switch (request.method) {
    case "GET":
    case "POST":
      return app.auth.handler(request);
    default:
      return methodNotAllowed();
  }
}

function decode(value: string | undefined): string {
  return decodeURIComponent(value ?? "");
}

function methodNotAllowed(): Response {
  return new Response(null, { status: 405 });
}
