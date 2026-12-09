import { Renderer } from "@openuidev/react-lang";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SCREEN_A } from "./examples.js";
import { INVOICE_TOTAL_CENTS } from "./gallery-data.js";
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
    const container = await render(SCREEN_A, actions);
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain(
          formatCents(INVOICE_TOTAL_CENTS),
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
    const container = await render(SCREEN_A, []);
    await act(async () => {
      await vi.waitFor(() => {
        expect(container.textContent).toContain("could not be loaded");
      });
    });
    expect(container.textContent).not.toContain(
      formatCents(INVOICE_TOTAL_CENTS),
    );
    expect(container.querySelector("[data-action='approve']")).toBeNull();
  });

  async function render(
    response: string,
    actions: Action[],
  ): Promise<HTMLDivElement> {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(
        <Renderer
          response={response}
          library={tallyhandLibrary}
          publishObservability={false}
          onAction={(event) => {
            actions.push({ type: event.type, params: event.params });
          }}
        />,
      );
    });
    return container;
  }
});

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
