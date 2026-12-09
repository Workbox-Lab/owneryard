import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import {
  createLibrary,
  createParser,
  defineComponent,
  parseMessage,
} from "@openuidev/lang-core";
import { createScriptedLlm, type StreamChatArgs } from "@tallyhand/llm";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MAX_AGENT_STEPS, runAgent } from "./turn.js";

const Text = defineComponent({
  name: "Text",
  description: "Prose.",
  props: z.object({ markdown: z.string() }),
  component: () => null,
});
const FallbackMessage = defineComponent({
  name: "FallbackMessage",
  description: "Shown when a screen cannot be parsed.",
  props: z.object({ text: z.string() }),
  component: () => null,
});
const ProposalCard = defineComponent({
  name: "ProposalCard",
  description: "A proposal waiting for a person.",
  props: z.object({ proposal_id: z.string() }),
  component: () => null,
});
const child = z.union([Text.ref, FallbackMessage.ref, ProposalCard.ref]);
const Screen = defineComponent({
  name: "Screen",
  description: "The root screen.",
  props: z.object({
    title: z.string(),
    children: z.array(child),
  }),
  component: () => null,
});
const library = createLibrary({
  components: [Screen, Text, FallbackMessage, ProposalCard],
  root: "Screen",
});

const VALID = [
  'root = Screen("Invoice", [card])',
  'card = ProposalCard("p_7Kq2")',
].join("\n");

function blocking(lang: string): number {
  return createParser(library.toJSONSchema(), library.root)
    .parse(lang)
    .meta.errors.filter((error) => error.severity !== "warning").length;
}

function fakeServer(mode: "all" | "read"): McpServer {
  const server = new McpServer(
    { name: "test", version: "0.0.0" },
    { capabilities: { tools: {} } },
  );
  server.registerTool(
    "list_deadlines",
    {
      description: "List filing dates.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => ({
      content: [{ type: "text" as const, text: "dates" }],
      structuredContent: { deadlines: [] },
    }),
  );
  if (mode === "all") {
    server.registerTool(
      "create_invoice",
      {
        description: "Propose an invoice.",
        inputSchema: z.object({ customer: z.string() }),
        annotations: { readOnlyHint: false },
      },
      async () => ({
        content: [{ type: "text" as const, text: "pending" }],
        structuredContent: { proposal_id: "p_7Kq2", status: "pending" },
      }),
    );
  }
  return server;
}

async function connect(mode: "all" | "read"): Promise<Client> {
  const handler = createMcpHandler(() => fakeServer(mode));
  const transport = new StreamableHTTPClientTransport(
    new URL("http://127.0.0.1/mcp"),
    { fetch: (input, init) => handler.fetch(new Request(input, init)) },
  );
  const client = new Client({ name: "agent-test", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

describe("agent turn", () => {
  it("streams valid OpenUI Lang and stores it", async () => {
    const client = await connect("read");
    const seen: StreamChatArgs[] = [];
    const llm = createScriptedLlm({
      chat: (args) => {
        seen.push(args);
        return [{ type: "text", text: VALID }];
      },
    });
    const turn = await runAgent({
      client,
      llm,
      library,
      message: "Draft an invoice for Acme",
    });
    expect(turn.status).toBe("valid");
    expect(turn.steps).toBe(1);
    expect(turn.proposalIds).toEqual([]);
    expect(blocking(turn.lang)).toBe(0);
    expect(parseMessage(turn.stored)).toMatchObject({
      content: VALID,
      end: true,
      context: { status: "valid", proposalIds: [] },
    });
    const system = seen[0]?.system ?? "";
    expect(system).toContain(
      "Use Query() only with these read tools: list_deadlines.",
    );
    expect(system).toContain(
      "Never state money amounts for pending changes in Text",
    );
    expect(system).toContain("at most 1 chart and 1 table");
    expect(system).not.toContain("create_invoice");
    expect(seen[0]?.tools?.map((tool) => tool.name)).toEqual([
      "list_deadlines",
    ]);
    await client.close();
  });

  it("calls a write tool through the MCP client and keeps the proposal", async () => {
    const client = await connect("all");
    let calls = 0;
    let system = "";
    const llm = createScriptedLlm({
      chat: (args) => {
        calls += 1;
        if (system.length === 0) system = args.system ?? "";
        const last = args.messages.at(-1)?.content ?? "";
        if (last.includes("proposal_id"))
          return [{ type: "text", text: VALID }];
        return [
          {
            type: "tool-call",
            name: "create_invoice",
            input: { customer: "Acme" },
          },
        ];
      },
    });
    const turn = await runAgent({
      client,
      llm,
      library,
      message: "Invoice Acme",
    });
    expect(calls).toBe(2);
    expect(turn.status).toBe("valid");
    expect(turn.proposalIds).toEqual(["p_7Kq2"]);
    expect(blocking(turn.lang)).toBe(0);
    expect(system).toContain(
      "Use Query() only with these read tools: list_deadlines.",
    );
    expect(system).toContain("create_invoice: Propose an invoice.");
    await client.close();
  });

  it("repairs once when the parser reports an error", async () => {
    const client = await connect("read");
    const llm = createScriptedLlm({
      chat: (args) => {
        const last = args.messages.at(-1)?.content ?? "";
        if (last.includes("failed validation")) {
          return [{ type: "text", text: VALID }];
        }
        return [{ type: "text", text: 'root = Screen("Invoice")' }];
      },
    });
    const turn = await runAgent({
      client,
      llm,
      library,
      message: "Show the invoice",
    });
    expect(turn.status).toBe("repaired");
    expect(turn.steps).toBe(1);
    expect(turn.lang).toBe(VALID);
    expect(blocking(turn.lang)).toBe(0);
    await client.close();
  });

  it("falls back after the repair still fails and keeps the proposal card", async () => {
    const client = await connect("all");
    const llm = createScriptedLlm({
      chat: (args) => {
        const last = args.messages.at(-1)?.content ?? "";
        if (last.includes("proposal_id")) {
          return [{ type: "text", text: "root = NotAComponent()" }];
        }
        if (last.includes("failed validation")) {
          return [{ type: "text", text: "still not lang" }];
        }
        return [
          {
            type: "tool-call",
            name: "create_invoice",
            input: { customer: "Acme" },
          },
        ];
      },
    });
    const turn = await runAgent({
      client,
      llm,
      library,
      message: "Invoice Acme",
    });
    expect(turn.status).toBe("fallback");
    expect(turn.proposalIds).toEqual(["p_7Kq2"]);
    expect(turn.lang).toContain("FallbackMessage(");
    expect(turn.lang).toContain('ProposalCard("p_7Kq2")');
    expect(blocking(turn.lang)).toBe(0);
    expect(parseMessage(turn.stored).context).toMatchObject({
      status: "fallback",
      proposalIds: ["p_7Kq2"],
    });
    await client.close();
  });

  it("stops the tool loop at 8 steps", async () => {
    const client = await connect("all");
    let calls = 0;
    const llm = createScriptedLlm({
      chat: () => {
        calls += 1;
        return [
          {
            type: "tool-call",
            name: "create_invoice",
            input: { customer: "Acme" },
          },
        ];
      },
    });
    const turn = await runAgent({
      client,
      llm,
      library,
      message: "Keep going",
    });
    expect(turn.steps).toBe(MAX_AGENT_STEPS);
    expect(calls).toBe(MAX_AGENT_STEPS + 1);
    expect(turn.status).toBe("fallback");
    expect(turn.proposalIds).toEqual(["p_7Kq2"]);
    await client.close();
  });
});
