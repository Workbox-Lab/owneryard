import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createParser } from "@openuidev/react-lang";
import { formatZaMoney } from "@tallyhand/country-za/display";
import { describe, expect, it } from "vitest";

import {
  ACTION_NAMES,
  COMPONENT_NAMES,
  SCREEN_A,
  SCREEN_B,
  SCREEN_B_QUERY,
  SCREEN_REST,
} from "./examples.js";
import { parseProposal } from "./host.js";
import { tallyhandLibrary } from "./library.js";
import { formatCents } from "./money.js";
import { ProposalCard } from "./proposals.js";

describe("tallyhandLibrary", () => {
  const parser = createParser(
    tallyhandLibrary.toJSONSchema(),
    tallyhandLibrary.root,
  );

  it("parses the invoice screen, the report screen, and the rest of the library", () => {
    for (const source of [SCREEN_A, SCREEN_B, SCREEN_REST]) {
      const parsed = parser.parse(source);
      expect(parsed.root, source).not.toBeNull();
      expect(parsed.meta.unresolved, source).toEqual([]);
      expect(
        parsed.meta.errors.filter((error) => error.severity !== "warning"),
        source,
      ).toEqual([]);
    }
  });

  it("parses the agent fallback screen", () => {
    const source = [
      'root = Screen("Message", [message, card0])',
      'message = FallbackMessage("I could not draw that screen.")',
      'card0 = ProposalCard("p_7Kq2")',
    ].join("\n");
    const parsed = parser.parse(source);
    expect(parsed.root).not.toBeNull();
    expect(parsed.meta.unresolved).toEqual([]);
    expect(
      parsed.meta.errors.filter((error) => error.severity !== "warning"),
    ).toEqual([]);
  });

  it("parses the profit-and-loss query against the tool's fields", () => {
    const parsed = parser.parse(SCREEN_B_QUERY);
    expect(parsed.root).not.toBeNull();
    expect(parsed.meta.unresolved).toEqual([]);
    expect(
      parsed.meta.errors.filter((error) => error.severity !== "warning"),
    ).toEqual([]);
    const tools = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../mcp-server/src/tools.ts",
      ),
      "utf8",
    );
    const reportBody = tools.slice(
      tools.indexOf("function reportBody"),
      tools.indexOf("async function comparisonReport"),
    );
    expect(reportBody).toContain("amount_cents");
    expect(reportBody).toContain("label: row.label");
    expect(reportBody).not.toContain("income_cents");
    for (const key of [
      "title",
      "currency",
      "rows",
      "basis",
      "comparison",
      "amount_cents",
    ]) {
      expect(SCREEN_B_QUERY).toContain(key);
    }
    expect(SCREEN_B_QUERY).not.toContain("income_cents");
  });

  it("names every component and custom action in the prompt", () => {
    const prompt = tallyhandLibrary.prompt();
    for (const name of COMPONENT_NAMES) {
      expect(prompt).toContain(name);
    }
    for (const name of ACTION_NAMES) {
      expect(prompt).toContain(name);
    }
    expect(prompt).toContain("@Approve");
  });

  it("lets ProposalCard take only an id", () => {
    expect(Object.keys(ProposalCard.props.shape)).toEqual(["proposal_id"]);
    expect(SCREEN_A).not.toContain("977500");
    expect(SCREEN_A).not.toContain("R9,775.00");
  });
});

describe("formatCents", () => {
  it("uses the formatter the host was given", () => {
    expect(formatCents(977500, formatZaMoney)).toBe(formatZaMoney(977500n));
    expect(formatCents(977500, (minor) => `X${minor.toString()}`)).toBe(
      "X977500",
    );
    expect(formatCents(1.5, formatZaMoney)).toBe("—");
  });
});

describe("parseProposal", () => {
  it("rejects a payload that has an amount and no preview", () => {
    expect(() =>
      parseProposal({ proposal_id: "p_7Kq2", total_cents: 1 }),
    ).toThrow(/preview/);
  });
});
