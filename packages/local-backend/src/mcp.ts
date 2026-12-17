import { createMcpHandler } from "@modelcontextprotocol/server";
import { zaPack } from "@tallyhand/country-za";
import type { AuditLogView } from "@tallyhand/core";
import { createMemoryLedger } from "@tallyhand/ledger";
import { buildServer, type CallerContext } from "@tallyhand/mcp-server";

import type { LocalBooks } from "./books.js";

type McpHandler = {
  fetch(request: Request): Promise<Response>;
};

/**
 * Loopback MCP for the local sidecar. The same proposal book is not required:
 * this handler serves the read tools against the in-memory ledger. Writes that
 * must survive a restart go through the HTTP proposal routes.
 */
export async function createLocalMcp(books: LocalBooks): Promise<McpHandler> {
  const ledger = createMemoryLedger({
    orgName: "Local books",
    baseCurrency: zaPack.currency,
  });
  for (const code of zaPack.taxCodes()) {
    await ledger.ensureTaxRate({
      name: code.name,
      code: code.code,
      rateBp: code.rateBp,
      direction: code.direction,
    });
  }
  const view: AuditLogView = { events: [], chainValid: true };
  const ctx: CallerContext = {
    caller: {
      userId: books.userId,
      role: "owner",
      channel: "desktop",
    },
    businessId: books.businessId,
    profile: {
      name: "Local books",
      vatNo: null,
      vatCategory: null,
      basis: "accrual",
      timezone: "UTC",
    },
    ledger,
    pack: zaPack,
    proposals: emptyBook(),
    audit: {
      read() {
        return view;
      },
      append() {
        throw new Error("Local MCP writes go through the proposal routes");
      },
    },
  };
  return createMcpHandler(() => buildServer(ctx));
}

function emptyBook(): CallerContext["proposals"] {
  return {
    async create() {
      throw new Error("Local MCP writes go through the proposal routes");
    },
    async approve() {
      throw new Error("Local MCP writes go through the proposal routes");
    },
  } as unknown as CallerContext["proposals"];
}
