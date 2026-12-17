import { Renderer } from "@openuidev/react-lang";
import { formatZaMoney } from "@tallyhand/country-za/display";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SCREEN_A } from "./examples.js";
import { INVOICE_TOTAL_CENTS } from "./gallery-data.js";
import {
  defaultLibraryHost,
  LibraryHostProvider,
  type LibraryHost,
} from "./host.js";
import { tallyhandLibrary } from "./library.js";
import { formatCents } from "./money.js";

type Action = { type: string; params: Record<string, unknown> };

const invoice = {
  proposal_id: "p_7Kq2",
  kind: "create_invoice",
  status: "pending",
  summary: "Invoice for Acme (Pty) Ltd",
  preview_hash: "preview-hash-7kq2",
  total_cents: INVOICE_TOTAL_CENTS,
  warnings: [{ severity: "info", message: "Check the tax invoice title." }],
  preview: {
    invoice_date: "2026-03-10",
    net_cents: 850_000,
    tax_cents: 127_500,
    total_cents: INVOICE_TOTAL_CENTS,
    lines: [
      {
        description: "Consulting",
        quantity: 10,
        total_cents: INVOICE_TOTAL_CENTS,
      },
    ],
  },
};

describe("ProposalCard", () => {
  const roots: Root[] = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    for (const root of roots) {
      root.unmount();
    }
    roots.length = 0;
    document.body.innerHTML = "";
  });

  it("shows the server preview and sends @Approve without amounts", async () => {
    const actions: Action[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        expect(String(input)).toBe("/api/proposals/p_7Kq2");
        return Response.json(invoice);
      }),
    );
    const container = await render(SCREEN_A, actions, zaHost);
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain(
          formatCents(INVOICE_TOTAL_CENTS, formatZaMoney),
        );
      });
    });
    expect(container.textContent).toContain("Check the tax invoice title.");
    expect(SCREEN_A).not.toContain(String(INVOICE_TOTAL_CENTS));

    const approve = container.querySelector(
      "[data-proposal-id='p_7Kq2'] [data-action='approve']",
    );
    if (!(approve instanceof HTMLButtonElement)) {
      throw new Error("Approve button is missing");
    }
    await act(async () => {
      approve.click();
    });
    expect(actions.at(-1)).toEqual({
      type: "Approve",
      params: { proposalId: "p_7Kq2" },
    });

    const reason = container.querySelector("input[name='reason']");
    if (!(reason instanceof HTMLInputElement)) {
      throw new Error("Reason field is missing");
    }
    await act(async () => {
      setInput(reason, "Wrong customer");
    });
    const reject = container.querySelector(
      "[data-proposal-id='p_7Kq2'] [data-action='reject']",
    );
    if (!(reject instanceof HTMLButtonElement)) {
      throw new Error("Reject button is missing");
    }
    await act(async () => {
      reject.click();
    });
    expect(actions.at(-1)).toEqual({
      type: "Reject",
      params: { proposalId: "p_7Kq2", reason: "Wrong customer" },
    });
  });

  it("does not invent an amount when the server fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 404 })),
    );
    const container = await render(SCREEN_A, [], zaHost);
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain("could not be loaded");
      });
    });
    expect(container.textContent).not.toContain(
      formatCents(INVOICE_TOTAL_CENTS, formatZaMoney),
    );
    expect(container.querySelector("[data-action='approve']")).toBeNull();
  });

  it("changes the amount when the country pack changes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(invoice)),
    );
    const swapped: LibraryHost = {
      ...defaultLibraryHost,
      formatMoney: (minor) => `U+${minor.toString()}`,
    };
    const container = await render(SCREEN_A, [], swapped);
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain(`U+${INVOICE_TOTAL_CENTS}`);
      });
    });
    const text = (container.textContent ?? "")
      .replaceAll("\u00A0", " ")
      .replaceAll("\u202F", " ");
    expect(text).not.toContain(
      formatZaMoney(BigInt(INVOICE_TOTAL_CENTS))
        .replaceAll("\u00A0", " ")
        .replaceAll("\u202F", " "),
    );
  });

  it("hides approve controls when the caller cannot approve", async () => {
    const view = await render(
      `root = Screen("Inbox", [card])\ncard = ProposalCard("p_7Kq2")`,
      [],
      {
        ...zaHost,
        canApprove: false,
        peekProposal: () => invoice,
      },
    );
    expect(view.querySelector("[data-action=approve]")).toBeNull();
    expect(view.querySelector("[data-action=reject]")).toBeNull();
    expect(view.querySelector("[data-testid=proposal-total]")).not.toBeNull();
  });

  it("bulk approves only at 0.90 with no warnings", async () => {
    const high = await render(
      `root = Screen("Bank", [review])\nreview = ReviewTable("p_high")`,
      [],
      reviewHost("p_high", [{ confidence: 0.9 }], []),
    );
    expect(
      high.querySelector<HTMLButtonElement>("[data-action=approve]")?.disabled,
    ).toBe(false);

    const low = await render(
      `root = Screen("Bank", [review])\nreview = ReviewTable("p_low")`,
      [],
      reviewHost("p_low", [{ confidence: 0.89 }], []),
    );
    expect(
      low.querySelector<HTMLButtonElement>("[data-action=approve]")?.disabled,
    ).toBe(true);
    expect(low.textContent).toContain("0.90");

    const missing = await render(
      `root = Screen("Bank", [review])\nreview = ReviewTable("p_missing")`,
      [],
      reviewHost("p_missing", [{}], []),
    );
    expect(
      missing.querySelector<HTMLButtonElement>("[data-action=approve]")
        ?.disabled,
    ).toBe(true);

    const warned = await render(
      `root = Screen("Bank", [review])\nreview = ReviewTable("p_warned")`,
      [],
      reviewHost(
        "p_warned",
        [{ confidence: 0.99 }],
        [{ message: "Check the balance." }],
      ),
    );
    expect(
      warned.querySelector<HTMLButtonElement>("[data-action=approve]")
        ?.disabled,
    ).toBe(true);
  });

  async function render(
    response: string,
    actions: Action[],
    host: LibraryHost,
  ): Promise<HTMLDivElement> {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(
        <LibraryHostProvider host={host}>
          <Renderer
            response={response}
            library={tallyhandLibrary}
            publishObservability={false}
            onAction={(event) => {
              actions.push({ type: event.type, params: event.params });
            }}
          />
        </LibraryHostProvider>,
      );
    });
    return container;
  }
});

const zaHost: LibraryHost = {
  ...defaultLibraryHost,
  formatMoney: formatZaMoney,
};

function reviewHost(
  id: string,
  lines: { confidence?: number }[],
  warnings: { message: string }[],
): LibraryHost {
  return {
    ...zaHost,
    peekProposal: (proposalId) =>
      proposalId === id
        ? {
            proposal_id: id,
            kind: "bank_import",
            status: "pending",
            warnings,
            preview: {
              lines: lines.map((line) => ({
                description: "Line",
                amount_cents: 100,
                ...(line.confidence !== undefined
                  ? { confidence: line.confidence }
                  : {}),
              })),
            },
          }
        : undefined,
  };
}

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
