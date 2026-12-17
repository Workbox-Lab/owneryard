import { createParser } from "@openuidev/react-lang";
import { zaPack } from "@tallyhand/country-za";
import { tallyhandLibrary } from "@tallyhand/ui-library";
import { describe, expect, it } from "vitest";

import { formatMoney } from "./format-money.js";
import {
  getProposal,
  getSettings,
  postApprove,
  postChat,
  postProxy,
  putSettings,
} from "./http.js";
import { invoiceLlm } from "./models.js";
import { createWebApp, signInWithOtp } from "./runtime.js";

const BASE = "http://127.0.0.1:3314";
const SECRET = "test-secret-test-secret-test-secret";
const LEDGER_KEY = "super-secret-ledger-key";

describe("invoice by chat", () => {
  it("approves a scripted invoice and refuses write tools on the proxy", async () => {
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: invoiceLlm(zaPack),
    });
    try {
      expect(formatMoney).toBe(zaPack.format.money);
      expect(app.formatMoney).toBe(zaPack.format.money);
      const cookie = await signInWithOtp(app, "owner@example.com");
      const chat = await postChat(
        app,
        post(cookie, "/api/chat", {
          thread_id: "t1",
          message: "Invoice Acme for consulting",
        }),
        tallyhandLibrary,
      );
      expect(chat.status).toBe(200);
      const body = (await chat.json()) as {
        status: string;
        lang: string;
        proposal_ids: string[];
      };
      expect(body.status).toBe("valid");
      expect(body.lang).toContain("ProposalCard");
      expect(body.lang).not.toContain("977500");
      expect(body.lang).not.toContain("85000");
      const parsed = createParser(
        tallyhandLibrary.toJSONSchema(),
        tallyhandLibrary.root,
      ).parse(body.lang);
      expect(
        parsed.meta.errors.filter((error) => error.severity !== "warning"),
      ).toEqual([]);
      const id = body.proposal_ids[0];
      if (id === undefined) {
        throw new Error("The chat did not return a proposal");
      }
      const loaded = await getProposal(
        app,
        get(cookie, `/api/proposals/${id}`),
        id,
      );
      expect(loaded.status).toBe(200);
      const detail = (await loaded.json()) as {
        preview: { total_cents: number };
        preview_hash: string;
      };
      expect(detail.preview.total_cents).toBe(977_500);
      expect(formatMoney(BigInt(detail.preview.total_cents))).toBe(
        zaPack.format.money(977_500n),
      );
      const approved = await postApprove(
        app,
        post(cookie, `/api/proposals/${id}/approve`, {
          preview_hash: detail.preview_hash,
        }),
        id,
      );
      expect(approved.status).toBe(200);
      const invoices = await app.ctx.ledger.listInvoices({});
      expect(invoices.map((invoice) => invoice.totalMinor)).toEqual([977_500n]);
      const kinds = app.ctx.audit
        .read(app.ctx.businessId)
        .events.map((event) => event.body.kind);
      expect(kinds).toContain("proposal.created");
      expect(kinds).toContain("proposal.approved");
      expect(kinds).toContain("proposal.committed");

      const denied = await postProxy(
        app,
        post(cookie, "/api/mcp-proxy", {
          name: "create_invoice",
          arguments: { customer_id: "x" },
        }),
      );
      expect(denied.status).toBe(403);
      expect(
        app.ctx.audit
          .read(app.ctx.businessId)
          .events.map((event) => event.body.kind),
      ).toContain("mcp.denied");
      expect(await app.ctx.ledger.listInvoices({})).toHaveLength(1);

      const allowed = await postProxy(
        app,
        post(cookie, "/api/mcp-proxy", {
          name: "find_customer",
          arguments: { query: "Acme" },
        }),
      );
      expect(allowed.status).toBe(200);

      const saved = await putSettings(
        app,
        post(cookie, "/api/settings", {
          ledger: { baseUrl: "http://127.0.0.1:3000", apiKey: LEDGER_KEY },
          models: {
            chat: {
              provider: "ollama",
              baseUrl: "http://127.0.0.1:11434",
              model: "local",
            },
            vision: {
              provider: "openai-compatible",
              baseUrl: "http://127.0.0.1:9",
              model: "vision",
            },
          },
          team: [
            { email: "owner@example.com", role: "owner" },
            { email: "books@example.com", role: "accountant" },
          ],
        }),
      );
      expect(saved.status).toBe(200);
      const settings = (await saved.json()) as {
        ledger: { apiKeyLast4: string };
        models: { chat: { model: string } };
        team: { email: string; role: string }[];
      };
      expect(JSON.stringify(settings)).not.toContain(LEDGER_KEY);
      expect(settings.ledger.apiKeyLast4).toBe(LEDGER_KEY.slice(-4));
      expect(settings.models.chat.model).toBe("local");
      expect(settings.team).toEqual([
        { email: "owner@example.com", role: "owner" },
        { email: "books@example.com", role: "accountant" },
      ]);
      const again = await getSettings(app, get(cookie, "/api/settings"));
      expect(JSON.stringify(await again.json())).not.toContain(LEDGER_KEY);

      const anon = await postChat(
        app,
        new Request(new URL("/api/chat", BASE), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: BASE,
          },
          body: JSON.stringify({ message: "hi" }),
        }),
        tallyhandLibrary,
      );
      expect(anon.status).toBe(401);
    } finally {
      await app.client.close();
    }
  });
});

function post(cookie: string, path: string, body: unknown): Request {
  return new Request(new URL(path, BASE), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE,
      cookie,
    },
    body: JSON.stringify(body),
  });
}

function get(cookie: string, path: string): Request {
  return new Request(new URL(path, BASE), {
    headers: { origin: BASE, cookie },
  });
}
