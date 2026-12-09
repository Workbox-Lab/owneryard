/**
 * Rules appended to the OpenUI library prompt. The read-tool names come from
 * the MCP tool list for this caller, which the server has already filtered.
 */
export function agentRules(readTools: readonly string[]): readonly string[] {
  const names = readTools.length === 0 ? "none" : readTools.join(", ");
  return [
    "Never state money amounts for pending changes in Text; always render ProposalCard(id) for any proposal you created.",
    `Use Query() only with these read tools: ${names}.`,
    "Format money only through components (they format Rand). Do not hand-format numbers.",
    "If the user asks for something outside bookkeeping for this business, say so briefly and offer bookkeeping help.",
    "Prefer one focused screen; at most 1 chart and 1 table unless asked.",
    "Do not use Mutation(). Writes are proposals from the agent tools. Render ProposalCard for each proposal those tools return.",
  ];
}

export const PROMPT_EXAMPLE = [
  'root = Screen("New invoice", [card])',
  'card = ProposalCard("p_example")',
].join("\n");
