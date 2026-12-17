import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import {
  MemoryAuditLog,
  ProposalBook,
  type Caller,
  type CountryPack,
  type ReturnKind,
} from "@tallyhand/core";
import { createMemoryLedger } from "@tallyhand/ledger";
import { describe, expect, it } from "vitest";

import { PROPOSAL_CARD_MIME, PROPOSAL_CARD_URI } from "./proposal-card.js";
import { buildServer, type CallerContext } from "./server.js";

const TOOLS_BASE = "f222a4ab030f42b144be48487c13acd77b8ba2f7";

describe("proposal card resource", () => {
  it("serves one HTML file and points create_invoice at it", async () => {
    const client = await connect(await context());
    const listed = await client.listResources();
    expect(listed.resources.map((resource) => resource.uri)).toContain(
      PROPOSAL_CARD_URI,
    );
    const read = await client.readResource({ uri: PROPOSAL_CARD_URI });
    const content = read.contents[0];
    if (content === undefined) {
      throw new Error("The card resource is missing");
    }
    expect(content).toMatchObject({
      uri: PROPOSAL_CARD_URI,
      mimeType: PROPOSAL_CARD_MIME,
    });
    expect(PROPOSAL_CARD_MIME).toBe("text/html;profile=mcp-app");
    if (!("text" in content) || typeof content.text !== "string") {
      throw new Error("The card resource has no HTML");
    }
    expect(externalMarkup(content.text)).toEqual([]);
    expect(content.text).toContain("approve_proposal");
    expect(content.text).toContain("callServerTool");

    const created = await client.callTool({
      name: "create_invoice",
      arguments: {
        proposal_ref: "nested",
        lines: [
          {
            description: "Signs",
            quantity: 1,
            unit_price_cents: 100,
            tax_code: "OUT",
          },
        ],
        invoice_date: "2026-03-02",
      },
    });
    expect(created.isError).not.toBe(true);
    expect(created._meta).toMatchObject({
      ui: { resourceUri: PROPOSAL_CARD_URI },
    });
  });

  it("fails when tool source changes beyond the resource URI", () => {
    const diff = execFileSync(
      "git",
      [
        "diff",
        "--no-ext-diff",
        TOOLS_BASE,
        "--",
        "packages/mcp-server/src/tools.ts",
        "packages/mcp-server/src/write-tools.ts",
      ],
      {
        cwd: repoRoot(),
        encoding: "utf8",
      },
    );
    expect(allowedToolDiff(diff), diff).toBe(true);
  });
});

function externalMarkup(html: string): string[] {
  const shell = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
  return [
    ...shell.matchAll(/<script\b[^>]*\bsrc=/g),
    ...shell.matchAll(/<link\b[^>]*\bhref=/g),
  ].map((match) => match[0]);
}

function allowedToolDiff(diff: string): boolean {
  if (diff.trim().length === 0) {
    return true;
  }
  for (const line of diff.split("\n")) {
    if (
      line.startsWith("diff ") ||
      line.startsWith("index ") ||
      line.startsWith("---") ||
      line.startsWith("+++") ||
      line.startsWith("@@") ||
      line.startsWith("\\")
    ) {
      continue;
    }
    if (!line.startsWith("+") && !line.startsWith("-")) {
      continue;
    }
    const body = line.slice(1);
    if (body.trim().length === 0) {
      continue;
    }
    if (!body.includes(PROPOSAL_CARD_URI)) {
      return false;
    }
  }
  return true;
}

function testPack(): CountryPack {
  return {
    code: "XX",
    currency: "EUR",
    vatRates: () => [{ id: "standard", rateBp: 1600 }],
    taxCodes: () => [
      {
        code: "OUT",
        name: "Output",
        direction: "output",
        rateBp: 1600,
        returnField: "1",
      },
    ],
    ledgerAccounts: () => [],
    invoiceRules: () => [],
    returnDraft(kind: ReturnKind): never {
      switch (kind) {
        case "VAT":
        case "PAYROLL":
          throw new Error(kind);
        default: {
          const unexpected: never = kind;
          throw new Error(String(unexpected));
        }
      }
    },
    deadlines: () => [],
    format: {
      money: (minor) => minor.toString(),
      parseMoney: (input) => BigInt(input),
    },
    bankProfiles: () => [],
  };
}

async function context(): Promise<CallerContext> {
  const caller: Caller = { userId: "owner", role: "owner", channel: "mcp" };
  const ledger = createMemoryLedger({ orgName: "North", baseCurrency: "EUR" });
  const audit = new MemoryAuditLog();
  return {
    caller,
    businessId: "business-1",
    profile: {
      name: "North",
      vatNo: null,
      vatCategory: null,
      basis: "accrual",
      timezone: "UTC",
    },
    ledger,
    pack: testPack(),
    proposals: new ProposalBook({
      committer: {
        async commit() {
          throw new Error("The card must not commit");
        },
      },
      audit,
      policy: () => ({
        writesPaused: false,
        staffApproveMaxMinor: 0n,
        twoPersonRule: false,
      }),
    }),
    audit,
    now: () => new Date("2026-03-20T00:00:00.000Z"),
  };
}

async function connect(ctx: CallerContext): Promise<Client> {
  const handler = createMcpHandler(() => buildServer(ctx));
  const transport = new StreamableHTTPClientTransport(
    new URL("http://127.0.0.1/mcp"),
    { fetch: (input, init) => handler.fetch(new Request(input, init)) },
  );
  const client = new Client({ name: "card-test", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

function repoRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "../../..");
}
