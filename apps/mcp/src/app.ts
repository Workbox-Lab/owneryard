import { createMcpHandler } from "@modelcontextprotocol/server";
import { createMcpHonoApp } from "@modelcontextprotocol/hono";
import { buildServer, type CallerContext } from "@tallyhand/mcp-server";
import type { Hono } from "hono";

export type SessionLookup = (token: string) => CallerContext | undefined;

/**
 * Streamable HTTP host. The bearer token is checked before the MCP handler,
 * and the handler only sees the session passed in as authInfo.
 */
export function createMcpApp(options: { session: SessionLookup }): Hono {
  const app = createMcpHonoApp();
  const handler = createMcpHandler((request) => {
    const token = request.authInfo?.token;
    const ctx = token === undefined ? undefined : options.session(token);
    if (ctx === undefined) {
      throw new Error("Missing session");
    }
    return buildServer(ctx);
  });
  app.all("/mcp", async (c) => {
    const token = bearer(c.req.header("authorization"));
    if (token === undefined || options.session(token) === undefined) {
      return c.json({ code: "FORBIDDEN" }, 401);
    }
    return handler.fetch(c.req.raw, {
      parsedBody: readParsedBody(c),
      authInfo: { token, clientId: token, scopes: ["read"] },
    });
  });
  return app;
}

function readParsedBody(c: { get: (key: never) => unknown }): unknown {
  return (c as unknown as { get(key: "parsedBody"): unknown }).get(
    "parsedBody",
  );
}

function bearer(header: string | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  const match = /^Bearer\s+(\S+)$/.exec(header);
  return match?.[1];
}
