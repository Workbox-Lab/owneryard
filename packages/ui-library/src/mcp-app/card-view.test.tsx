import { formatZaMoney } from "@tallyhand/country-za/display";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { formatCents } from "../money.js";
import { cardFormatMoney, ProposalCardView } from "./card-view.js";
import { proposalFromToolResult } from "./proposal-from-result.js";

const proposal = {
  proposal_id: "p_7Kq2",
  kind: "create_invoice",
  status: "pending",
  summary: "Invoice",
  preview_hash: "hash-7kq2",
  total_cents: 116_000,
  preview: {
    total_cents: 116_000,
    net_cents: 100_000,
    tax_cents: 16_000,
    lines: [{ description: "Signs", quantity: 2, total_cents: 116_000 }],
  },
};

const roots: Root[] = [];

describe("proposal card view", () => {
  afterEach(() => {
    for (const root of roots) {
      root.unmount();
    }
    roots.length = 0;
    document.body.innerHTML = "";
  });

  it("formats money with the host country-pack formatter", async () => {
    expect(cardFormatMoney).toBe(formatZaMoney);
    const container = await render(cardFormatMoney, async () => undefined);
    expect(container.textContent).toContain(
      formatCents(116_000, formatZaMoney),
    );
  });

  it("uses the formatter the host passes in", async () => {
    const swapped = (minor: bigint) => `U+${minor.toString()}`;
    const container = await render(swapped, async () => undefined);
    expect(container.textContent).toContain("U+116000");
    expect(container.textContent).not.toContain(
      formatCents(116_000, formatZaMoney),
    );
  });

  it("asks the host to call approve_proposal and does not write a ledger", async () => {
    const calls: { name: string; arguments: Record<string, unknown> }[] = [];
    const container = await render(cardFormatMoney, async (request) => {
      calls.push({
        name: "approve_proposal",
        arguments: {
          proposal_id: request.proposal_id,
          preview_hash: request.preview_hash,
        },
      });
    });
    const approve = container.querySelector("[data-action='approve']");
    if (!(approve instanceof HTMLButtonElement)) {
      throw new Error("Approve button is missing");
    }
    await act(async () => {
      approve.click();
    });
    expect(calls).toEqual([
      {
        name: "approve_proposal",
        arguments: {
          proposal_id: "p_7Kq2",
          preview_hash: "hash-7kq2",
        },
      },
    ]);
    expect(container.innerHTML).not.toContain("ledger");
  });
});

describe("proposal from a tool result", () => {
  it("reads the canonical preview", () => {
    expect(
      proposalFromToolResult({ structuredContent: proposal }),
    ).toMatchObject({
      proposal_id: "p_7Kq2",
      preview_hash: "hash-7kq2",
      total_cents: 116_000,
    });
    expect(
      proposalFromToolResult({ isError: true, structuredContent: proposal }),
    ).toBeUndefined();
  });
});

async function render(
  formatMoney: (minor: bigint) => string,
  onApprove: (request: {
    proposal_id: string;
    preview_hash: string;
  }) => Promise<void>,
): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(
      <ProposalCardView
        proposal={proposal}
        formatMoney={formatMoney}
        onApprove={onApprove}
      />,
    );
  });
  return container;
}
