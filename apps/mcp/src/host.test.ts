import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/client/stdio";
import { PRODUCT_NAME } from "@tallyhand/config";
import { describe, expect, it } from "vitest";

import { createMcpApp } from "./app.js";
import { memoryContext } from "./memory.js";

function localRequest(
  method: string,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://127.0.0.1/mcp", {
    method,
    headers: { host: "127.0.0.1", ...headers },
  });
}

describe("mcp host", () => {
  it("names the stdio command from the product name", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { bin?: Record<string, string> };
    const bin = pkg.bin ?? {};
    expect(Object.keys(bin)).toEqual([`${PRODUCT_NAME.toLowerCase()}-mcp`]);
    expect(bin[`${PRODUCT_NAME.toLowerCase()}-mcp`]).toBe("./dist/stdio.js");
  });

  it("rejects a request that has no session", async () => {
    const app = createMcpApp({ session: () => undefined });
    const response = await app.fetch(localRequest("POST"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: "FORBIDDEN" });
  });

  it("serves get_business_profile for a known bearer token", async () => {
    const ctx = memoryContext({
      orgName: "North",
      currency: "EUR",
      timezone: "UTC",
      role: "owner",
      channel: "http",
    });
    const app = createMcpApp({
      session: (token) => (token === "secret" ? ctx : undefined),
    });
    const denied = await app.fetch(
      localRequest("POST", { authorization: "Bearer other" }),
    );
    expect(denied.status).toBe(401);
    const transport = new StreamableHTTPClientTransport(
      new URL("http://127.0.0.1/mcp"),
      {
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers);
          headers.set("host", "127.0.0.1");
          headers.set("authorization", "Bearer secret");
          return app.fetch(new Request(input, { ...init, headers }));
        },
      },
    );
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(transport);
    const profile = await client.callTool({
      name: "get_business_profile",
      arguments: {},
    });
    expect(profile.isError).not.toBe(true);
    expect(profile.structuredContent).toMatchObject({
      name: "North",
      base_currency: "EUR",
      timezone: "UTC",
      ledger_status: "ok",
    });
    await client.close();
  });

  it("lists tools and reads the profile over stdio", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../dist/stdio.js", import.meta.url))],
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      stderr: "pipe",
      env: {
        ...getDefaultEnvironment(),
        LEDGER_CURRENCY: "EUR",
        ORG_NAME: "North",
        MCP_ROLE: "owner",
      },
    });
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(transport);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("get_business_profile");
    expect(names).toContain("create_invoice");
    expect(names).not.toContain("approve_proposal");
    expect(names).not.toContain("reject_proposal");
    const profile = await client.callTool({
      name: "get_business_profile",
      arguments: {},
    });
    expect(profile.structuredContent).toMatchObject({
      name: "North",
      base_currency: "EUR",
      timezone: "UTC",
      ledger_status: "ok",
    });
    await client.close();
  });

  it("exits when the ledger currency is missing", async () => {
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL("../dist/stdio.js", import.meta.url))],
      {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        env: getDefaultEnvironment(),
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let stderr = "";
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    const code = await new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve(null);
      }, 5_000);
      child.once("exit", (status) => {
        clearTimeout(timer);
        resolve(status);
      });
    });
    expect(code).toBe(1);
    expect(stderr).toContain("LEDGER_CURRENCY");
  });
});
