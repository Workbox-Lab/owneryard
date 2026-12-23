import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";

import { zaPack } from "@tallyhand/country-za";
import { formatZaMoney } from "@tallyhand/country-za/display";
import { afterAll, describe, expect, it } from "vitest";

import { externalIpv4, startLocalBackend, type LocalServer } from "./server.js";

const directories: string[] = [];
const servers: LocalServer[] = [];

afterAll(async () => {
  await Promise.all(servers.map((server) => server.close()));
  await Promise.all(
    directories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

async function directory(): Promise<string> {
  const created = await mkdtemp(join(tmpdir(), "tallyhand-local-"));
  directories.push(created);
  return created;
}

function auth(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

describe("local mode without Docker", () => {
  it("creates and approves a proposal, then keeps the audit chain after restart", async () => {
    const dataDir = await directory();
    const token = "loopback-token";
    const first = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
    });
    servers.push(first);
    const createdResponse = await fetch(`${first.url}/api/proposals`, {
      method: "POST",
      headers: { ...auth(token), "content-type": "application/json" },
      body: JSON.stringify({
        kind: "create_invoice",
        totalMinor: 100,
        preview: { totalMinor: "100" },
        ledgerPayload: { line: "work" },
      }),
    });
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()) as {
      id: string;
      previewHash: string;
      formatted: string;
      ledgerRef: string | null;
      status: string;
    };
    expect(created.ledgerRef).toBeNull();
    expect(created.status).toBe("pending");
    expect(created.formatted).toBe(formatZaMoney(100n));
    const listed = await fetch(`${first.url}/api/proposals`, {
      headers: auth(token),
    });
    expect(listed.status).toBe(200);
    const proposals = (await listed.json()) as { id: string }[];
    expect(proposals.map((proposal) => proposal.id)).toContain(created.id);
    const bare = await fetch(`${first.url}/api/proposals`);
    expect(bare.status).toBe(401);
    const approvedResponse = await fetch(
      `${first.url}/api/proposals/${created.id}/approve`,
      {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({ previewHash: created.previewHash }),
      },
    );
    expect(approvedResponse.status).toBe(200);
    const approved = (await approvedResponse.json()) as {
      status: string;
      ledgerRef: string | null;
      formatted: string;
    };
    expect(approved.status).toBe("approved");
    expect(approved.ledgerRef).toBeNull();
    expect(JSON.stringify(approved)).not.toContain("local-");
    expect(approved.formatted).toBe(formatZaMoney(100n));
    const auditResponse = await fetch(`${first.url}/api/audit`, {
      headers: auth(token),
    });
    const audit = (await auditResponse.json()) as {
      chainValid: boolean;
      events: { body: { kind: string } }[];
    };
    expect(audit.chainValid).toBe(true);
    const kinds = audit.events.map((event) => event.body.kind);
    expect(kinds).toContain("proposal.created");
    expect(kinds).toContain("proposal.approved");
    expect(kinds).not.toContain("proposal.committed");
    expect(kinds.indexOf("proposal.created")).toBeLessThan(
      kinds.indexOf("proposal.approved"),
    );
    const queued = await fetch(`${first.url}/api/jobs`, {
      method: "POST",
      headers: { ...auth(token), "content-type": "application/json" },
      body: JSON.stringify({ name: "noop", payload: { n: 1 } }),
    });
    const job = (await queued.json()) as { id: string };
    let status = "";
    for (let attempt = 0; attempt < 40 && status !== "done"; attempt += 1) {
      const current = await fetch(`${first.url}/api/jobs/${job.id}`, {
        headers: auth(token),
      });
      status = ((await current.json()) as { status: string }).status;
      if (status !== "done") {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    expect(status).toBe("done");
    await first.close();

    const second = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
    });
    servers.push(second);
    const again = await fetch(`${second.url}/api/proposals/${created.id}`, {
      headers: auth(token),
    });
    expect(again.status).toBe(200);
    const stored = (await again.json()) as {
      status: string;
      ledgerRef: string | null;
      formatted: string;
    };
    expect(stored.status).toBe("approved");
    expect(stored.ledgerRef).toBeNull();
    expect(stored.formatted).toBe(formatZaMoney(100n));
    const auditAgain = (await (
      await fetch(`${second.url}/api/audit`, { headers: auth(token) })
    ).json()) as { chainValid: boolean };
    expect(auditAgain.chainValid).toBe(true);
  });
});

describe("loopback token and bind", () => {
  it("answers 401 without the token and refuses other interfaces", async () => {
    const dataDir = await directory();
    const token = "loopback-token";
    const server = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
    });
    servers.push(server);
    expect((await fetch(`${server.url}/api/health`)).status).toBe(401);
    expect(
      (
        await fetch(`${server.url}/api/proposals`, {
          method: "POST",
          headers: {
            authorization: "Bearer wrong-token",
            "content-type": "application/json",
          },
          body: "{}",
        })
      ).status,
    ).toBe(401);
    const health = await fetch(`${server.url}/api/health`, {
      headers: auth(token),
    });
    expect(health.status).toBe(200);
    const body = (await health.json()) as {
      product: string;
      api_version: number;
    };
    expect(body.product.length).toBeGreaterThan(0);
    expect(body.api_version).toBe(1);
    expect(JSON.stringify(body).includes(token)).toBe(false);
    const missingMcp = await fetch(`${server.url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(missingMcp.status).toBe(401);
    const mcp = await fetch(`${server.url}/mcp`, {
      method: "POST",
      headers: { ...auth(token), "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "local-test", version: "0.0.0" },
        },
      }),
    });
    expect(mcp.status).not.toBe(401);
    expect(mcp.status).toBeLessThan(500);
    expect(loopbackOnly(server.port)).toBe(true);
    for (const address of externalIpv4()) {
      await expect(connectRefused(address, server.port)).resolves.toBe(true);
    }
  });

  it("starts from the process entry on 127.0.0.1", async () => {
    const dataDir = await directory();
    const token = "process-token-marker";
    const child = spawn(
      process.execPath,
      [join(import.meta.dirname, "../dist/main.js")],
      {
        env: {
          ...process.env,
          LOCAL_HOST: "127.0.0.1",
          LOCAL_PORT: "0",
          LOCAL_TOKEN: token,
          LOCAL_DATA_DIR: dataDir,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    try {
      const line = await readUntil(child, "listening ");
      expect(line.includes(token)).toBe(false);
      const url = line.slice(line.indexOf("http://"));
      expect(url.startsWith("http://127.0.0.1:")).toBe(true);
      expect((await fetch(`${url}/api/health`)).status).toBe(401);
      const health = await fetch(`${url}/api/health`, { headers: auth(token) });
      expect(health.status).toBe(200);
      const port = Number(new URL(url).port);
      expect(loopbackOnly(port)).toBe(true);
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
      expect(await connectRefused("127.0.0.1", port)).toBe(true);
      const again = await startLocalBackend({
        host: "127.0.0.1",
        port: 0,
        token,
        dataDir,
      });
      servers.push(again);
      const healthAgain = await fetch(`${again.url}/api/health`, {
        headers: auth(token),
      });
      expect(healthAgain.status).toBe(200);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
        await new Promise((resolve) => child.once("exit", resolve));
      }
    }
  });
});

describe("mcp binary name", () => {
  it("stays owneryard-mcp", () => {
    const pkg = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../../apps/mcp/package.json"),
        "utf8",
      ),
    ) as { bin: Record<string, string> };
    expect(pkg.bin["owneryard-mcp"]).toBe("./dist/stdio.js");
  });
});

function loopbackOnly(port: number): boolean {
  const hexPort = port.toString(16).toUpperCase().padStart(4, "0");
  const v4 = readFileSync("/proc/net/tcp", "utf8");
  const listeners = v4
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(
      (columns) => columns[3] === "0A" && columns[1]?.endsWith(`:${hexPort}`),
    );
  if (listeners.length === 0) {
    return false;
  }
  if (listeners.some((columns) => !columns[1]?.startsWith("0100007F:"))) {
    return false;
  }
  const v6 = readFileSync("/proc/net/tcp6", "utf8");
  return !v6.split("\n").some((line) => {
    const columns = line.trim().split(/\s+/);
    return columns[3] === "0A" && columns[1]?.endsWith(`:${hexPort}`);
  });
}

function connectRefused(address: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: address, port, timeout: 400 });
    socket.once("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(true);
    });
  });
}

describe("local mode with Docker", () => {
  it("approves the setup proposal only after it is pending, over HTTP", async () => {
    const ledger = await stubLedger(zaPack.currency);
    const dataDir = await directory();
    const token = "loopback-token";
    const apiKey = "ledger-setup-key";
    const server = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
      ledger: { baseUrl: ledger.url, apiKey },
    });
    servers.push(server);
    const createdResponse = await fetch(`${server.url}/api/ledger/setup`, {
      method: "POST",
      headers: auth(token),
    });
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()) as {
      id: string;
      status: string;
      previewHash: string;
      formatted: string;
      ledgerRef: string | null;
    };
    expect(created.status).toBe("pending");
    expect(created.ledgerRef).toBeNull();
    expect(created.formatted).toBe(formatZaMoney(0n));
    expect(ledger.posts).toEqual([]);
    const approvedResponse = await fetch(
      `${server.url}/api/proposals/${created.id}/approve`,
      {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({ previewHash: created.previewHash }),
      },
    );
    expect(approvedResponse.status).toBe(200);
    const approved = (await approvedResponse.json()) as {
      status: string;
      formatted: string;
      error: string | null;
    };
    expect(approved.status).toBe("committed");
    expect(approved.error).toBeNull();
    expect(approved.formatted).toBe(formatZaMoney(0n));
    expect(JSON.stringify(approved)).not.toContain(apiKey);
    expect(
      ledger.posts.filter((path) => path === "/api/tax-rates"),
    ).toHaveLength(zaPack.taxCodes().length);
    expect(
      ledger.posts.filter((path) => path === "/api/accounts"),
    ).toHaveLength(zaPack.ledgerAccounts().length);
    const firstCode = zaPack.taxCodes()[0]?.code;
    const firstAccount = zaPack.ledgerAccounts()[0]?.code;
    expect(ledger.taxRates.some((row) => row.code === firstCode)).toBe(true);
    expect(ledger.accounts.some((row) => row.code === firstAccount)).toBe(true);
    const mappings = (await (
      await fetch(`${server.url}/api/ledger/mappings`, { headers: auth(token) })
    ).json()) as {
      taxRates: { code: string; ledgerId: string }[];
      accounts: { key: string; ledgerId: string }[];
    };
    expect(mappings.taxRates).toHaveLength(zaPack.taxCodes().length);
    expect(mappings.accounts).toHaveLength(zaPack.ledgerAccounts().length);
    expect(mappings.taxRates.some((row) => row.code === firstCode)).toBe(true);
    const audit = (await (
      await fetch(`${server.url}/api/audit`, { headers: auth(token) })
    ).json()) as { chainValid: boolean; events: { body: { kind: string } }[] };
    expect(audit.chainValid).toBe(true);
    const kinds = audit.events.map((event) => event.body.kind);
    expect(kinds).toContain("proposal.created");
    expect(kinds).toContain("proposal.committed");
    await server.close();
    const again = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
    });
    servers.push(again);
    const stored = (await (
      await fetch(`${again.url}/api/ledger/mappings`, { headers: auth(token) })
    ).json()) as { taxRates: unknown[] };
    expect(stored.taxRates).toHaveLength(zaPack.taxCodes().length);
    await ledger.close();
  });

  it("does not approve setup when the ledger currency differs", async () => {
    const ledger = await stubLedger("XXX");
    const dataDir = await directory();
    const token = "loopback-token";
    const server = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
      ledger: { baseUrl: ledger.url, apiKey: "ledger-setup-key" },
    });
    servers.push(server);
    const created = (await (
      await fetch(`${server.url}/api/ledger/setup`, {
        method: "POST",
        headers: auth(token),
      })
    ).json()) as { id: string; previewHash: string };
    expect(ledger.posts).toEqual([]);
    const approved = (await (
      await fetch(`${server.url}/api/proposals/${created.id}/approve`, {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({ previewHash: created.previewHash }),
      })
    ).json()) as { status: string; error: string | null; formatted: string };
    expect(approved.status).toBe("failed");
    expect(approved.formatted).toBe(formatZaMoney(0n));
    expect(ledger.posts).toEqual([]);
    await ledger.close();
  });

  it("does not switch to a file ledger when Docker was not connected", async () => {
    const dataDir = await directory();
    const token = "loopback-token";
    const server = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
    });
    servers.push(server);
    const created = (await (
      await fetch(`${server.url}/api/ledger/setup`, {
        method: "POST",
        headers: auth(token),
      })
    ).json()) as { id: string; previewHash: string; status: string };
    expect(created.status).toBe("pending");
    const approved = (await (
      await fetch(`${server.url}/api/proposals/${created.id}/approve`, {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({ previewHash: created.previewHash }),
      })
    ).json()) as { status: string; error: string | null; formatted: string };
    expect(approved.status).toBe("failed");
    expect(approved.error).toContain("not connected");
    expect(approved.error?.toLowerCase()).not.toContain("beancount");
    expect(approved.formatted).toBe(formatZaMoney(0n));
  });

  it("does not invent a ledger ref for an invoice when Docker is connected", async () => {
    const ledger = await stubLedger(zaPack.currency);
    const dataDir = await directory();
    const token = "loopback-token";
    const server = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
      ledger: { baseUrl: ledger.url, apiKey: "ledger-setup-key" },
    });
    servers.push(server);
    const created = (await (
      await fetch(`${server.url}/api/proposals`, {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({
          kind: "create_invoice",
          totalMinor: 100,
          preview: { totalMinor: "100" },
          ledgerPayload: { line: "work" },
        }),
      })
    ).json()) as { id: string; previewHash: string };
    const approved = (await (
      await fetch(`${server.url}/api/proposals/${created.id}/approve`, {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({ previewHash: created.previewHash }),
      })
    ).json()) as { status: string; ledgerRef: string | null };
    expect(approved.status).toBe("approved");
    expect(approved.ledgerRef).toBeNull();
    expect(ledger.posts).toEqual([]);
    const audit = (await (
      await fetch(`${server.url}/api/audit`, { headers: auth(token) })
    ).json()) as { events: { body: { kind: string } }[] };
    const kinds = audit.events.map((event) => event.body.kind);
    expect(kinds).toContain("proposal.approved");
    expect(kinds).not.toContain("proposal.committed");
    await ledger.close();
  });
});

describe("commit jobs and update idle", () => {
  it("reports busy while a proposal commit is running, then idle", async () => {
    const dataDir = await directory();
    const token = "loopback-token";
    const previous = process.env.LOCAL_COMMIT_HOLD_MS;
    process.env.LOCAL_COMMIT_HOLD_MS = "400";
    const server = await startLocalBackend({
      host: "127.0.0.1",
      port: 0,
      token,
      dataDir,
    });
    servers.push(server);
    try {
      const created = (await (
        await fetch(`${server.url}/api/proposals`, {
          method: "POST",
          headers: { ...auth(token), "content-type": "application/json" },
          body: JSON.stringify({
            kind: "create_invoice",
            totalMinor: 100,
            preview: { totalMinor: "100" },
            ledgerPayload: { line: "work" },
          }),
        })
      ).json()) as { id: string; previewHash: string };
      const idleBefore = (await (
        await fetch(`${server.url}/api/idle`, { headers: auth(token) })
      ).json()) as { idle: boolean };
      expect(idleBefore.idle).toBe(true);
      const approving = fetch(
        `${server.url}/api/proposals/${created.id}/approve`,
        {
          method: "POST",
          headers: { ...auth(token), "content-type": "application/json" },
          body: JSON.stringify({ previewHash: created.previewHash }),
        },
      );
      let sawBusy = false;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const idle = (await (
          await fetch(`${server.url}/api/idle`, { headers: auth(token) })
        ).json()) as { idle: boolean };
        if (!idle.idle) {
          sawBusy = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(sawBusy).toBe(true);
      const approved = (await (await approving).json()) as {
        status: string;
        ledgerRef: string | null;
      };
      expect(approved.status).toBe("approved");
      expect(approved.ledgerRef).toBeNull();
      const idleAfter = (await (
        await fetch(`${server.url}/api/idle`, { headers: auth(token) })
      ).json()) as { idle: boolean };
      expect(idleAfter.idle).toBe(true);
      const refused = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...auth(token), "content-type": "application/json" },
        body: JSON.stringify({ name: "proposal.commit", payload: {} }),
      });
      expect(refused.status).toBe(400);
    } finally {
      if (previous === undefined) {
        delete process.env.LOCAL_COMMIT_HOLD_MS;
      } else {
        process.env.LOCAL_COMMIT_HOLD_MS = previous;
      }
    }
  });
});

type LedgerRow = Record<string, unknown>;

async function stubLedger(currency: string): Promise<{
  url: string;
  posts: string[];
  taxRates: LedgerRow[];
  accounts: LedgerRow[];
  close(): Promise<void>;
}> {
  const taxRates: LedgerRow[] = [];
  const accounts: LedgerRow[] = [];
  const posts: string[] = [];
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (
      request.method === "GET" &&
      url.pathname === "/api/organization/current"
    ) {
      writeJson(response, {
        metadata: {
          base_currency: currency,
          name: "Books",
          organization_id: "org",
        },
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/tax-rates") {
      writeJson(response, { data: taxRates });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/accounts") {
      writeJson(response, { data: accounts });
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(404);
      response.end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on("end", () => {
      const body = JSON.parse(
        Buffer.concat(chunks).toString("utf8"),
      ) as LedgerRow;
      posts.push(url.pathname);
      if (url.pathname === "/api/tax-rates") {
        const row = {
          id: `tax-${taxRates.length + 1}`,
          name: body.name,
          code: body.code,
          rate: body.rate,
        };
        taxRates.push(row);
        writeJson(response, row);
        return;
      }
      if (url.pathname === "/api/accounts") {
        const detail =
          typeof body.accountType === "string" ? body.accountType : "";
        const row = {
          id: `acct-${accounts.length + 1}`,
          name: body.name,
          code: body.code,
          type: rootType(detail),
          accountType: detail,
          currencyCode: body.currencyCode,
        };
        accounts.push(row);
        writeJson(response, row);
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The stub ledger did not bind");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    posts,
    taxRates,
    accounts,
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

function rootType(detail: string): string {
  switch (detail) {
    case "asset":
    case "liability":
    case "equity":
    case "income":
    case "expense":
      return detail;
    default:
      return "liability";
  }
}

function writeJson(response: ServerResponse, body: unknown): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function readUntil(child: ChildProcess, marker: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => {
      reject(new Error(`sidecar did not print ${marker}: ${text}`));
    }, 30_000);
    child.stderr?.on("data", (chunk: Buffer) => {
      text += chunk.toString("utf8");
      if (text.includes(marker)) {
        clearTimeout(timer);
        const line = text.split("\n").find((item) => item.includes(marker));
        resolve((line ?? text).trim());
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`sidecar exited ${code}: ${text}`));
    });
  });
}
