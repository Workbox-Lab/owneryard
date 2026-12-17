import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { buildProposalCardHtml } from "./build-html.js";

const committed = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../packages/mcp-server/src/ui-resources/proposal-card.html",
);

describe("proposal card bundle", () => {
  it("is one HTML file that matches the compiled view", async () => {
    const fresh = await buildProposalCardHtml();
    expect(fresh).toContain("approve_proposal");
    expect(fresh).toContain("callServerTool");
    expect(readFileSync(committed, "utf8")).toBe(fresh);
  }, 60_000);
});
