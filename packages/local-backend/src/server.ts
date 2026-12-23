import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { networkInterfaces } from "node:os";

import { PRODUCT_NAME } from "@tallyhand/config/product";
import { ProposalError } from "@tallyhand/core";
import { enqueueJob, getJob } from "@tallyhand/queue";

import {
  commitsIdle,
  openBooks,
  type LocalBooks,
  type LocalLedger,
} from "./books.js";
import { startJobWorker } from "./jobs.js";
import { createLocalMcp } from "./mcp.js";

const API_VERSION = 1;

export type LocalServerOptions = {
  host: string;
  port: number;
  token: string;
  dataDir: string;
  ledger?: LocalLedger | null;
};

export type LocalServer = {
  url: string;
  port: number;
  close(): Promise<void>;
};

/**
 * Serves proposals, the audit chain, jobs, and MCP on 127.0.0.1.
 * Every route, including health, requires the loopback bearer token.
 */
export async function startLocalBackend(
  options: LocalServerOptions,
): Promise<LocalServer> {
  if (options.host !== "127.0.0.1") {
    throw new Error("The local backend only listens on 127.0.0.1");
  }
  if (options.token.length === 0) {
    throw new Error("A loopback token is required");
  }
  const books = await openBooks(options.dataDir, options.ledger ?? null);
  const stopJobs = startJobWorker(books.sql, 50);
  let closed = false;
  let mcp: Awaited<ReturnType<typeof createLocalMcp>> | null = null;
  const server = createServer((request, response) => {
    void handle(request, response, options.token, books, async () => {
      mcp ??= await createLocalMcp(books);
      return mcp;
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, () => {
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The local backend did not bind to 127.0.0.1");
  }
  if (address.address !== "127.0.0.1") {
    throw new Error("The local backend did not bind to 127.0.0.1");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      stopJobs();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      await books.close();
    },
  };
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  token: string,
  books: LocalBooks,
  mcp: () => Promise<{ fetch(request: Request): Promise<Response> }>,
): Promise<void> {
  try {
    if (!authorized(request, token)) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    if (path === "/mcp" || path.startsWith("/mcp/")) {
      await forwardMcp(request, response, mcp);
      return;
    }
    if (request.method === "GET" && path === "/api/idle") {
      sendJson(response, 200, { idle: await commitsIdle(books.sql) });
      return;
    }
    if (request.method === "GET" && path === "/api/health") {
      sendJson(response, 200, {
        product: PRODUCT_NAME,
        version: "0.0.0",
        api_version: API_VERSION,
      });
      return;
    }
    if (request.method === "GET" && path === "/api/audit") {
      sendJson(response, 200, await books.readAudit());
      return;
    }
    if (request.method === "POST" && path === "/api/ledger/setup") {
      sendJson(response, 201, await books.createSetupProposal());
      return;
    }
    if (request.method === "GET" && path === "/api/ledger/mappings") {
      sendJson(response, 200, await books.readMappings());
      return;
    }
    if (request.method === "GET" && path === "/api/proposals") {
      sendJson(response, 200, await books.listProposals());
      return;
    }
    if (request.method === "POST" && path === "/api/proposals") {
      const body = await readJson(request);
      const created = await books.createProposal({
        kind: requiredString(body.kind, "kind"),
        totalMinor: requiredMinor(body.totalMinor),
        input: objectField(body.input),
        ledgerPayload: objectField(body.ledgerPayload),
        preview: objectField(body.preview),
      });
      sendJson(response, 201, created);
      return;
    }
    const approve = path.match(/^\/api\/proposals\/([^/]+)\/approve$/);
    if (request.method === "POST" && approve !== null) {
      const id = decodeURIComponent(approve[1] ?? "");
      const body = await readJson(request);
      const saved = await books.approveProposal(
        id,
        requiredString(body.previewHash, "previewHash"),
      );
      sendJson(response, 200, saved);
      return;
    }
    const proposal = path.match(/^\/api\/proposals\/([^/]+)$/);
    if (request.method === "GET" && proposal !== null) {
      const id = decodeURIComponent(proposal[1] ?? "");
      const saved = await books.readProposal(id);
      if (saved === null) {
        sendJson(response, 404, { error: "not found" });
        return;
      }
      sendJson(response, 200, saved);
      return;
    }
    if (request.method === "POST" && path === "/api/jobs") {
      const body = await readJson(request);
      const name = requiredString(body.name, "name");
      if (name === "proposal.commit") {
        throw new HttpError(400, "proposal.commit is started by approval");
      }
      const id = await enqueueJob(books.sql, name, body.payload ?? {});
      sendJson(response, 201, { id });
      return;
    }
    const job = path.match(/^\/api\/jobs\/([^/]+)$/);
    if (request.method === "GET" && job !== null) {
      const id = decodeURIComponent(job[1] ?? "");
      const saved = await getJob(books.sql, id);
      if (saved === null) {
        sendJson(response, 404, { error: "not found" });
        return;
      }
      sendJson(response, 200, saved);
      return;
    }
    sendJson(response, 404, { error: "not found" });
  } catch (error: unknown) {
    if (error instanceof ProposalError) {
      sendJson(response, error.status, { error: error.code });
      return;
    }
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    sendJson(response, 500, { error: "The local backend failed" });
  }
}

function authorized(request: IncomingMessage, token: string): boolean {
  const header = request.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return false;
  }
  const presented = Buffer.from(header.slice("Bearer ".length));
  const expected = Buffer.from(token);
  if (presented.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(presented, expected);
}

async function forwardMcp(
  request: IncomingMessage,
  response: ServerResponse,
  mcp: () => Promise<{ fetch(request: Request): Promise<Response> }>,
): Promise<void> {
  const handler = await mcp();
  const body = await readBody(request);
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === "string") {
      headers.set(name, value);
    }
  }
  const method = request.method ?? "GET";
  const init: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = body;
  }
  const upstream = await handler.fetch(
    new Request(`http://127.0.0.1${request.url ?? "/mcp"}`, init),
  );
  const text = await upstream.text();
  response.writeHead(upstream.status, {
    "content-type": upstream.headers.get("content-type") ?? "application/json",
  });
  response.end(text);
}

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

async function readJson(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const text = await readBody(request);
  if (text.trim().length === 0) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "The request was not JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "The request was not a JSON object");
  }
  return parsed as Record<string, unknown>;
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_000_000) {
      throw new HttpError(413, "The request is too large");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new HttpError(400, `${name} is required`);
  }
  return value;
}

function requiredMinor(value: unknown): bigint {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    return BigInt(value);
  }
  throw new HttpError(400, "totalMinor is required");
}

function objectField(value: unknown): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "Expected an object");
  }
  return value as Record<string, unknown>;
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/** IPv4 addresses that are not loopback. Used by the bind test. */
export function externalIpv4(): string[] {
  const found: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== "IPv4") {
        continue;
      }
      found.push(entry.address);
    }
  }
  return found;
}
