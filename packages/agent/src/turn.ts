import type { Client } from "@modelcontextprotocol/client";
import {
  buildMessage,
  createParser,
  type Library,
  type ToolSpec,
} from "@openuidev/lang-core";
import { PRODUCT_NAME } from "@tallyhand/config";
import type { ChatMessage, Llm, ToolDefinition } from "@tallyhand/llm";
import { z } from "zod";

import { PROMPT_EXAMPLE, agentRules } from "./rules.js";

/** Model rounds in the tool loop. The repair call is separate. */
export const MAX_AGENT_STEPS = 8;

export type AgentStatus = "valid" | "repaired" | "fallback";

export type AgentTurn = {
  status: AgentStatus;
  lang: string;
  stored: string;
  proposalIds: readonly string[];
  steps: number;
};

export type AgentRequest = {
  client: Client;
  llm: Llm;
  library: Library;
  message: string;
  history?: readonly ChatMessage[];
  signal?: AbortSignal;
};

type ListedTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  readOnly: boolean;
};

type ToolCall = {
  name: string;
  input: unknown;
};

const looseInput: z.ZodType = z.looseObject({});

/**
 * One bookkeeping turn. Lists MCP tools, prompts the model with the OpenUI
 * library, streams OpenUI Lang, parses it, repairs once, then falls back.
 * Write tools only return proposals. This does not approve or file them.
 */
export async function runAgent(input: AgentRequest): Promise<AgentTurn> {
  const listed = await listTools(input.client);
  const system = systemPrompt(input.library, listed);
  const toolDefs = listed.map(toToolDefinition);
  const messages: ChatMessage[] = [
    ...(input.history ?? []),
    { role: "user", content: input.message },
  ];
  const proposalIds: string[] = [];
  let steps = 0;
  let lang = "";

  while (steps < MAX_AGENT_STEPS) {
    steps += 1;
    const response = await complete(input.llm, {
      messages,
      system,
      ...(toolDefs.length > 0 ? { tools: toolDefs } : {}),
      ...(input.signal !== undefined ? { signal: input.signal } : {}),
    });
    if (response.calls.length === 0) {
      lang = response.text;
      break;
    }
    const results = await runTools(input.client, listed, response.calls);
    for (const id of results.proposalIds) {
      if (!proposalIds.includes(id)) proposalIds.push(id);
    }
    messages.push({
      role: "assistant",
      content:
        response.text.length > 0 ? response.text : calledLine(response.calls),
    });
    messages.push({ role: "user", content: results.transcript });
    lang = response.text;
  }

  const parsed = blockingErrors(input.library, lang);
  if (parsed.length === 0) {
    return finish("valid", lang, proposalIds, steps);
  }
  const repaired = await complete(input.llm, {
    messages: [
      ...messages,
      { role: "user", content: repairRequest(lang, parsed) },
    ],
    system,
    ...(input.signal !== undefined ? { signal: input.signal } : {}),
  });
  if (blockingErrors(input.library, repaired.text).length === 0) {
    return finish("repaired", repaired.text, proposalIds, steps);
  }
  return finish(
    "fallback",
    fallbackLang(repaired.text, proposalIds),
    proposalIds,
    steps,
  );
}

function finish(
  status: AgentStatus,
  lang: string,
  proposalIds: readonly string[],
  steps: number,
): AgentTurn {
  return {
    status,
    lang,
    stored: buildMessage({
      content: lang,
      context: { status, proposalIds },
      end: true,
    }),
    proposalIds,
    steps,
  };
}

function systemPrompt(library: Library, tools: readonly ListedTool[]): string {
  const readTools = tools.filter((tool) => tool.readOnly);
  const libraryPrompt = library.prompt({
    preamble: [
      `${PRODUCT_NAME} keeps the books for one business.`,
      "The final assistant message is OpenUI Lang for this library.",
      "Call the agent tools when you need figures. Write tools only return proposals.",
    ].join(" "),
    additionalRules: [...agentRules(readTools.map((tool) => tool.name))],
    examples: [PROMPT_EXAMPLE],
    tools: readTools.map(toToolSpec),
    toolCalls: readTools.length > 0,
  });
  return `${libraryPrompt}\n\n${agentToolSection(tools)}`;
}

function agentToolSection(tools: readonly ListedTool[]): string {
  const lines = [
    "## Agent tools",
    "These tools are already limited to this person's role. Write tools return proposals and do not change the ledger.",
  ];
  if (tools.length === 0) {
    lines.push("No tools are available.");
    return lines.join("\n");
  }
  for (const tool of tools) {
    const description = tool.description ?? "";
    lines.push(
      description.length > 0
        ? `- ${tool.name}: ${description}`
        : `- ${tool.name}`,
    );
  }
  return lines.join("\n");
}

function toToolSpec(tool: ListedTool): ToolSpec {
  return {
    name: tool.name,
    ...(tool.description !== undefined
      ? { description: tool.description }
      : {}),
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema ?? { type: "object" },
    annotations: { readOnlyHint: true },
  };
}

function toToolDefinition(tool: ListedTool): ToolDefinition {
  return {
    name: tool.name,
    description: tool.description ?? tool.name,
    inputSchema: looseInput,
  };
}

async function listTools(client: Client): Promise<ListedTool[]> {
  const result = await client.listTools();
  return result.tools.map((tool) => {
    const description = tool.description;
    const outputSchema = tool.outputSchema;
    return {
      name: tool.name,
      ...(description !== undefined ? { description } : {}),
      inputSchema: asRecord(tool.inputSchema),
      ...(outputSchema !== undefined
        ? { outputSchema: asRecord(outputSchema) }
        : {}),
      readOnly: tool.annotations?.readOnlyHint === true,
    };
  });
}

async function runTools(
  client: Client,
  listed: readonly ListedTool[],
  calls: readonly ToolCall[],
): Promise<{ transcript: string; proposalIds: string[] }> {
  const lines = ["Tool results:"];
  const proposalIds: string[] = [];
  for (const call of calls) {
    const tool = listed.find((candidate) => candidate.name === call.name);
    if (tool === undefined) {
      lines.push(`${call.name}: unknown tool`);
      continue;
    }
    const args = asArguments(call.input);
    if (args === undefined) {
      lines.push(`${call.name}: arguments must be an object`);
      continue;
    }
    try {
      const result = await client.callTool({
        name: call.name,
        arguments: args,
      });
      const body = result.structuredContent;
      if (result.isError !== true && tool.readOnly !== true) {
        const id = proposalId(body);
        if (id !== undefined) proposalIds.push(id);
      }
      lines.push(
        `${call.name}: ${JSON.stringify(body ?? textOf(result.content))}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Tool failed";
      lines.push(`${call.name}: ${message}`);
    }
  }
  return { transcript: lines.join("\n"), proposalIds };
}

function proposalId(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return undefined;
  }
  const record = body as Record<string, unknown>;
  const id = record.proposal_id;
  if (typeof id !== "string" || id.length === 0) return undefined;
  if (record.status !== undefined && record.status !== "pending")
    return undefined;
  return id;
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const item of content) {
    if (
      typeof item === "object" &&
      item !== null &&
      "text" in item &&
      typeof item.text === "string"
    ) {
      parts.push(item.text);
    }
  }
  return parts.join("\n");
}

function asArguments(input: unknown): Record<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  return input as Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return { type: "object" };
}

function calledLine(calls: readonly ToolCall[]): string {
  return `Called ${calls.map((call) => call.name).join(", ")}.`;
}

async function complete(
  llm: Llm,
  args: {
    messages: readonly ChatMessage[];
    system: string;
    tools?: readonly ToolDefinition[];
    signal?: AbortSignal;
  },
): Promise<{ text: string; calls: ToolCall[] }> {
  let text = "";
  const calls: ToolCall[] = [];
  for await (const event of llm.streamChat(args)) {
    switch (event.type) {
      case "text":
        text += event.text;
        break;
      case "tool-call":
        calls.push({ name: event.name, input: event.input });
        break;
      case "error":
        throw new Error(event.message);
      case "done":
        break;
      default: {
        const unexpected: never = event;
        throw new Error(`Unknown stream event: ${String(unexpected)}`);
      }
    }
  }
  return { text, calls };
}

function blockingErrors(library: Library, lang: string): string[] {
  try {
    const parser =
      library.root === undefined
        ? createParser(library.toJSONSchema())
        : createParser(library.toJSONSchema(), library.root);
    const result = parser.parse(lang);
    const errors = result.meta.errors
      .filter((error) => error.severity !== "warning")
      .map(
        (error) =>
          `${error.code} ${error.component} ${error.path}: ${error.message}`,
      );
    for (const name of result.meta.unresolved) {
      errors.push(`unresolved ${name}: referenced but not defined`);
    }
    if (result.root === null && errors.length === 0) {
      errors.push("no-root: the message did not produce a screen");
    }
    return errors;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Parse failed";
    return [`parse-failed: ${message}`];
  }
}

function repairRequest(lang: string, errors: readonly string[]): string {
  return [
    "The OpenUI Lang failed validation. Return only corrected OpenUI Lang.",
    "Errors:",
    ...errors,
    "Program:",
    lang,
  ].join("\n");
}

function fallbackLang(text: string, proposalIds: readonly string[]): string {
  const children = [
    "message",
    ...proposalIds.map((_, index) => `card${index}`),
  ];
  const lines = [
    `root = Screen("Message", [${children.join(", ")}])`,
    `message = FallbackMessage(${JSON.stringify(text.length > 0 ? text : "I could not draw that screen.")})`,
  ];
  proposalIds.forEach((id, index) => {
    lines.push(`card${index} = ProposalCard(${JSON.stringify(id)})`);
  });
  return lines.join("\n");
}
