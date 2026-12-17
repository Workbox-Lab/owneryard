import { PRODUCT_NAME } from "@tallyhand/config";
import { authorize } from "@tallyhand/core";
import { McpServer } from "@modelcontextprotocol/server";

import type { CallerContext } from "./context.js";
import { proposalCardMeta, registerProposalCard } from "./proposal-card.js";
import { fail, fromThrown, ok, type ToolCallResult } from "./result.js";
import { summarise, toolAllowed, tools as readTools } from "./tools.js";
import { writeTools } from "./write-tools.js";

const tools = [...readTools, ...writeTools];

export type { BusinessProfile, CallerContext } from "./context.js";

/**
 * MCP server for one caller. Tools are registered here, after the role check.
 * Each handler also checks the role, so hiding a tool is not the only gate.
 */
export function buildServer(ctx: CallerContext): McpServer {
  const server = new McpServer(
    { name: PRODUCT_NAME, version: "0.0.0" },
    { capabilities: { tools: {} } },
  );
  for (const tool of tools) {
    if (!tool.listed || !toolAllowed(ctx, tool.action)) {
      continue;
    }
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.input,
        annotations: { readOnlyHint: tool.readOnly },
        ...(tool.name === "create_invoice"
          ? { _meta: proposalCardMeta() }
          : {}),
      },
      async (args) => {
        const result = await runTool(ctx, tool.name, args);
        if (tool.name !== "create_invoice" || result.isError === true) {
          return result;
        }
        return { ...result, _meta: proposalCardMeta() };
      },
    );
  }
  registerProposalCard(server);
  return server;
}

/** Runs one tool. Listing a tool is not the only role check. */
export async function runTool(
  ctx: CallerContext,
  name: string,
  args: unknown,
): Promise<ToolCallResult> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (tool === undefined) {
    return fail("NOT_FOUND", "Unknown tool");
  }
  if (tool.gate === "before" && !authorize(ctx.caller, tool.action).ok) {
    return fail("FORBIDDEN", "Not allowed");
  }
  const parsed = tool.input.safeParse(args ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail("VALIDATION", issue?.message ?? "Invalid input");
  }
  try {
    const body = await tool.run(ctx, parsed.data);
    return ok(summarise(tool.name, body), body);
  } catch (error) {
    return fromThrown(error);
  }
}
