import { readFileSync } from "node:fs";

import {
  registerAppResource,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";

/** MCP Apps resource for the proposal card. The URI is the plan's. */
export const PROPOSAL_CARD_URI = "ui://tallyhand/proposal-card";

/** MIME type the MCP Apps profile requires. */
export const PROPOSAL_CARD_MIME = RESOURCE_MIME_TYPE;

/**
 * Serves the compiled card. The HTML is one file. Approve inside it asks
 * the host to call `approve_proposal`.
 */
export function registerProposalCard(server: McpServer): void {
  const html = proposalCardHtml();
  registerAppResource(
    server,
    "Proposal card",
    PROPOSAL_CARD_URI,
    {
      description:
        "Proposal card. Approve asks the host to call approve_proposal.",
    },
    () => ({
      contents: [
        {
          uri: PROPOSAL_CARD_URI,
          mimeType: PROPOSAL_CARD_MIME,
          text: html,
        },
      ],
    }),
  );
}

/** Tool result metadata that points a host at the card. */
export function proposalCardMeta(): { ui: { resourceUri: string } } {
  return { ui: { resourceUri: PROPOSAL_CARD_URI } };
}

function proposalCardHtml(): string {
  try {
    return readFileSync(
      new URL("./ui-resources/proposal-card.html", import.meta.url),
      "utf8",
    );
  } catch (error) {
    if (!isMissing(error)) {
      throw error;
    }
  }
  return readFileSync(
    new URL("../src/ui-resources/proposal-card.html", import.meta.url),
    "utf8",
  );
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
