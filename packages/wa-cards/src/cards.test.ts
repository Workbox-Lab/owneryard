import { describe, expect, it } from "vitest";

import {
  ServiceWindow,
  allowedSend,
  editListSource,
  proposalCardSource,
  renderWhatsApp,
} from "./lang.js";

const slipBody = [
  "🧾 *Builders Depot* · 3 Dec 2026",
  "Total *R650,00* incl. VAT",
  "VAT *R84,78*",
  "Repairs & maintenance",
].join("\n");

describe("proposal cards", () => {
  it("renders at most three short buttons and a short body", async () => {
    const source = proposalCardSource(slipBody, [
      { name: "approve", label: "Approve", tap: "approve" },
      { name: "edit", label: "Edit", tap: "edit" },
      { name: "reject", label: "Reject", tap: "reject" },
      { name: "extra", label: "Extra", tap: "extra" },
    ]);
    const rendered = await renderWhatsApp(source);
    expect(rendered.output).toMatchSnapshot();
    const message = rendered.output[0] as {
      interactive: {
        body: { text: string };
        action: { buttons: { reply: { title: string } }[] };
      };
    };
    const buttons = message.interactive.action.buttons;
    expect(buttons.length).toBeLessThanOrEqual(3);
    expect(buttons.map((button) => button.reply.title)).toEqual([
      "Approve",
      "Edit",
      "Reject",
    ]);
    for (const button of buttons) {
      expect(button.reply.title.length).toBeLessThanOrEqual(20);
    }
    expect(message.interactive.body.text.length).toBeLessThanOrEqual(1024);
    expect(message.interactive.body.text).toContain("Builders Depot");
  });

  it("renders an edit list instead of a fourth button", async () => {
    const source = editListSource("What should I change on Builders Depot?", [
      { value: "cat", label: "Category" },
      {
        value: "tax",
        label: "VAT treatment",
        description: "Standard / zero-rated / no VAT claim",
      },
      { value: "amt", label: "Amount or VAT" },
      { value: "date", label: "Date" },
      { value: "personal", label: "Not a business expense" },
    ]);
    const rendered = await renderWhatsApp(source);
    const message = rendered.output[0] as {
      interactive: {
        type: string;
        action: { sections: { rows: { title: string }[] }[] };
      };
    };
    expect(message.interactive.type).toBe("list");
    const rows = message.interactive.action.sections[0]?.rows ?? [];
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(rows.map((row) => row.title)).toEqual([
      "Category",
      "VAT treatment",
      "Amount or VAT",
      "Date",
      "Not a business expense",
    ]);
    for (const row of rows) {
      expect(row.title.length).toBeLessThanOrEqual(24);
    }
  });
});

describe("service window", () => {
  it("allows a session send inside 24 hours and only a template after that", () => {
    const window = new ServiceWindow();
    const opened = new Date("2026-03-20T10:00:00.000Z");
    window.noteInbound("27821234567", opened);
    const inside = new Date(opened.getTime() + 23 * 60 * 60 * 1000);
    const outside = new Date(opened.getTime() + 24 * 60 * 60 * 1000);
    expect(window.isOpen("27821234567", inside)).toBe(true);
    expect(window.isOpen("27821234567", outside)).toBe(false);
    expect(
      allowedSend(window.isOpen("27821234567", inside), {
        kind: "session",
        body: "card",
      }),
    ).toEqual({ kind: "session", body: "card" });
    expect(
      allowedSend(window.isOpen("27821234567", outside), {
        kind: "session",
        body: "card",
      }),
    ).toBeUndefined();
    expect(
      allowedSend(false, {
        kind: "template",
        name: "th_pending_approvals_v1",
        parameters: ["1"],
      }),
    ).toEqual({
      kind: "template",
      name: "th_pending_approvals_v1",
      parameters: ["1"],
    });
  });
});
