#!/usr/bin/env node
import { serve } from "@hono/node-server";

import { createMcpApp } from "./app.js";
import { memoryContextFromEnv } from "./memory.js";

const token = process.env.MCP_TOKEN?.trim();
if (token === undefined || token.length === 0) {
  console.error("MCP_TOKEN is required");
  process.exit(1);
}
const ctx = memoryContextFromEnv("http");
const app = createMcpApp({
  session: (value) => (value === token ? ctx : undefined),
});
const port = Number(process.env.PORT ?? "8787");
const hostname = process.env.BIND_HOST?.trim() || "127.0.0.1";
serve({ fetch: app.fetch, hostname, port });
