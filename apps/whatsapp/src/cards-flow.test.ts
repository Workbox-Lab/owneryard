import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { MemoryStore } from "@openuidev/channels";
import {
  MemoryAuditLog,
  ProposalBook,
  type CommitRequest,
  type LedgerCommitter,
} from "@tallyhand/core";
import { exclusiveLine, formatRand } from "@tallyhand/country-za";
import { describe, expect, it } from "vitest";

import { createWhatsAppHost, type WhatsAppHost } from "./app.js";
import { REVIEW_ON_WEB, type SlipRead } from "./flow.js";
import { refusalText } from "./invoice.js";
import { templateRegistry } from "./templates.js";

const SECRET = "test-app-secret";
const PHONE = "+27821234567";
const OWNER = "27821234567";
const STAFF = "27829876543";
const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");

const slip: SlipRead = {
  supplier: "Builders Depot",
  dateLabel: "3 Dec 2026",
  totalMinor: 1_000n,
  vatMinor: 130n,
  category: "Repairs & maintenance",
  confidence: 0.95,
};

function fixture(name: string): string {
  return readFileSync(join(fixtureDir, name), "utf8");
}

function sign(body: string): string {
  return `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

function ledger() {
  const calls: CommitRequest[] = [];
  const port: LedgerCommitter = {
    commit(request) {
      calls.push(request);
      return Promise.resolve({ ledgerRef: `ledger-${request.reference}` });
    },
  };
  return { calls, port };
}

function hostFor(total: SlipRead, max = 5_000_000n) {
  const books = ledger();
  const audit = new MemoryAuditLog();
  const book = new ProposalBook({
    committer: books.port,
    audit,
    policy: () => ({
      writesPaused: false,
      staffApproveMaxMinor: 100n,
      twoPersonRule: false,
    }),
    now: () => new Date("2026-03-20T10:00:00.000Z"),
  });
  let nextCode = 482913;
  const host = createWhatsAppHost({
    appSecret: SECRET,
    verifyToken: "verify-token",
    displayNumber: "27820001111",
    sealKey: "test-seal",
    audit,
    now: () => new Date("2026-03-20T12:00:00.000Z"),
    code: () => String(nextCode++),
    cards: {
      book,
      audit,
      messages: new MemoryStore(),
      formatMoney: (minor) => formatRand(minor).replaceAll("\u00a0", " "),
      waApproveMaxMinor: max,
      readSlip: () => Promise.resolve(total),
      transcribe: () =>
        Promise.resolve({
          text: "Invoice Acme ten hours at eight fifty, thirty days",
        }),
      price: ({ quantity, unitMinor }) =>
        exclusiveLine({ quantity, unitMinor, taxCode: "SR" }),
      media: (id) =>
        id === "media-slip" || id === "media-voice"
          ? { bytes: Uint8Array.from([1, 2, 3]), mime: "image/jpeg" }
          : undefined,
    },
  });
  return { host, book, audit, calls: books.calls };
}

async function post(host: WhatsAppHost, raw: string): Promise<void> {
  const response = await host.app.request(
    "http://localhost/webhooks/whatsapp",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sign(raw),
      },
      body: raw,
    },
  );
  expect(response.status).toBe(200);
  await host.settle();
}

function message(raw: string, patch: Record<string, unknown>): string {
  const parsed = JSON.parse(raw) as {
    entry: { changes: { value: { messages: Record<string, unknown>[] } }[] }[];
  };
  const current = parsed.entry[0]?.changes[0]?.value.messages[0];
  if (current === undefined) {
    throw new Error("Fixture has no message");
  }
  parsed.entry[0]?.changes[0]?.value.messages.splice(0, 1, {
    ...current,
    ...patch,
  });
  return JSON.stringify(parsed);
}

async function link(
  host: WhatsAppHost,
  phone: string,
  userId: string,
  role: "owner" | "staff",
) {
  const created = host.createLinkCode({
    userId,
    businessId: "business-1",
    businessName: "Thandi Signs (Pty) Ltd",
    phoneE164: phone,
    role,
  });
  const digits = phone.replace(/\D/g, "");
  await post(
    host,
    message(fixture("inbound-link.json"), {
      from: digits,
      id: `wamid.link.${digits}`,
      text: { body: `LINK ${created.code}` },
    }),
  );
}

function buttonReply(
  from: string,
  id: string,
  buttonId: string,
  contextId: string,
): string {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from,
                  id,
                  timestamp: "1710000100",
                  type: "interactive",
                  context: { id: contextId },
                  interactive: {
                    type: "button_reply",
                    button_reply: { id: buttonId, title: "Approve" },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  });
}

function titles(payload: unknown): string[] {
  const messages = payload as {
    interactive?: {
      action?: { buttons?: { reply?: { title?: string; id?: string } }[] };
    };
  }[];
  return (messages[0]?.interactive?.action?.buttons ?? []).map(
    (button) => button.reply?.title ?? "",
  );
}

function buttonId(payload: unknown, title: string): string {
  const messages = payload as {
    interactive?: {
      action?: { buttons?: { reply?: { title?: string; id?: string } }[] };
    };
  }[];
  const button = (messages[0]?.interactive?.action?.buttons ?? []).find(
    (item) => item.reply?.title === title,
  );
  const id = button?.reply?.id;
  if (id === undefined) {
    throw new Error(`No ${title} button`);
  }
  return id;
}

describe("whatsapp cards", () => {
  it("turns a slip fixture into a proposal card", async () => {
    const { host } = hostFor(slip);
    await link(host, PHONE, "owner-1", "owner");
    await post(host, fixture("inbound-slip.json"));
    const card = host.replies().find((reply) => reply.payload !== undefined);
    expect(card?.body).toContain("Builders Depot");
    const payload = card?.payload as {
      interactive: {
        body: { text: string };
        action: { buttons: { reply: { title: string } }[] };
      };
    }[];
    const buttons = payload[0]?.interactive.action.buttons ?? [];
    expect(buttons.length).toBeLessThanOrEqual(3);
    expect(titles(payload)).toEqual(["Approve", "Edit", "Reject"]);
    for (const button of buttons) {
      expect(button.reply.title.length).toBeLessThanOrEqual(20);
    }
    expect(payload[0]?.interactive.body.text.length).toBeLessThanOrEqual(1024);
  });

  it("commits an owner tap, asks staff to review on web, and ignores an unlinked number", async () => {
    const { host, book, audit, calls } = hostFor(slip);
    await link(host, PHONE, "owner-1", "owner");
    await link(host, `+${STAFF}`, "staff-1", "staff");
    await post(host, fixture("inbound-slip.json"));
    const card = host.replies().find((reply) => reply.messageId !== undefined);
    const approve = buttonId(card?.payload, "Approve");
    const contextId = card?.messageId ?? "";
    await post(
      host,
      buttonReply("27820000000", "wamid.unlinked", approve, contextId),
    );
    const proposalId = book.list({ businessId: "business-1" })[0]?.id ?? "";
    expect(book.get(proposalId).status).toBe("pending");
    expect(
      audit
        .read("business-1")
        .events.some((event) => event.body.kind === "wa.ignored"),
    ).toBe(true);
    await post(host, buttonReply(STAFF, "wamid.staff", approve, contextId));
    expect(host.replies().at(-1)?.body).toBe(REVIEW_ON_WEB);
    expect(book.get(proposalId).status).toBe("pending");
    expect(calls).toHaveLength(0);
    await post(host, buttonReply(OWNER, "wamid.owner", approve, contextId));
    expect(book.get(proposalId).status).toBe("committed");
    expect(calls).toHaveLength(1);
  });

  it("omits Approve above the WhatsApp maximum", async () => {
    const { host } = hostFor({ ...slip, totalMinor: 5_000_001n });
    await link(host, PHONE, "owner-1", "owner");
    await post(host, fixture("inbound-slip.json"));
    const card = host.replies().find((reply) => reply.payload !== undefined);
    expect(titles(card?.payload)).toEqual(["Review on web", "Edit", "Reject"]);
  });

  it("turns a voice note into an invoice card", async () => {
    const { host, book } = hostFor(slip);
    await link(host, PHONE, "owner-1", "owner");
    await post(host, fixture("inbound-voice.json"));
    const card = host.replies().find((reply) => reply.payload !== undefined);
    expect(card?.body).toContain("Acme");
    expect(titles(card?.payload)).toContain("Approve");
    expect(
      book.list({ businessId: "business-1" }).map((item) => item.kind),
    ).toEqual(["create_invoice"]);
  });

  it("renders the edit list when Edit is tapped", async () => {
    const { host } = hostFor(slip);
    await link(host, PHONE, "owner-1", "owner");
    await post(host, fixture("inbound-slip.json"));
    const card = host.replies().find((reply) => reply.messageId !== undefined);
    await post(
      host,
      buttonReply(
        OWNER,
        "wamid.edit",
        buttonId(card?.payload, "Edit"),
        card?.messageId ?? "",
      ),
    );
    const list = host.replies().at(-1)?.payload as {
      interactive?: {
        type?: string;
        action?: { sections?: { rows: { title: string }[] }[] };
      };
    }[];
    expect(list[0]?.interactive?.type).toBe("list");
    const rows = list[0]?.interactive?.action?.sections?.[0]?.rows ?? [];
    expect(rows.map((row) => row.title)).toContain("Category");
    expect(rows.length).toBeLessThanOrEqual(10);
  });

  it("replies to an off-topic prompt with the scoped refusal", async () => {
    const { host } = hostFor(slip);
    await link(host, PHONE, "owner-1", "owner");
    await post(
      host,
      message(fixture("inbound-unknown.json"), {
        id: "wamid.joke",
        text: { body: "Tell me a joke" },
      }),
    );
    expect(host.replies().at(-1)?.body).toBe(
      refusalText("Thandi Signs (Pty) Ltd"),
    );
  });

  it("keeps template definitions for a later submission", () => {
    const registry = templateRegistry();
    expect(registry.map((template) => template.name)).toEqual([
      "th_pending_approvals_v1",
      "th_vat_due_v1",
      "th_link_code_v1",
    ]);
    expect(registry.map((template) => template.category)).toEqual([
      "utility",
      "utility",
      "authentication",
    ]);
    expect(registry[0]?.buttons?.[0]?.text).toBe("Show them");
  });
});
