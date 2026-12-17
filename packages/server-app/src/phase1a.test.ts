import { draftEmp201, draftVat201, zaPack } from "@tallyhand/country-za";
import {
  BULK_APPROVE_MIN_CONFIDENCE,
  bulkApproveBlocked,
} from "@tallyhand/ui-library";
import { describe, expect, it } from "vitest";

import { getProposal, postApprove, postProxy, putSettings } from "./http.js";
import { unconfiguredLlm } from "./models.js";
import { createWebApp, signInWithOtp } from "./runtime.js";
import {
  getAudit,
  getDocument,
  getReturn,
  getTools,
  postBankImport,
  postEmp201,
  postSlip,
  postVat201,
} from "./screens.js";
import { scriptedSlip } from "./scripted-slip.js";

const BASE = "http://127.0.0.1:3314";
const SECRET = "test-secret-test-secret-test-secret";
const EMAIL = "owner@example.com";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FNB = [
  "Date,Description,Amount,Balance",
  '01/03/2026,PAYMENT RECEIVED,"R1 500.00","R2 500.00"',
  "02/03/2026,CARD PURCHASE,-40.50,2459.50",
].join("\n");
const GENERIC = ["Date,Description,Amount", "2026-04-02,TRANSFER,10.00"].join(
  "\n",
);
const HIDDEN_WRITES = [
  "find_or_create_customer",
  "create_customer",
  "create_invoice",
  "send_invoice",
  "record_payment",
  "record_expense_from_slip",
  "record_expense",
  "import_bank_csv",
  "categorise_transactions",
  "reconcile",
  "mark_vat201_filed",
  "update_proposal",
  "approve_proposal",
  "reject_proposal",
];

describe("phase 1A screens", () => {
  it("reviews a slip and posts a net and VAT split only after approve", async () => {
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
    });
    try {
      const extracted = scriptedSlip(zaPack);
      const cookie = await signInWithOtp(app, EMAIL);
      const before = await app.ctx.ledger.salesTaxLiability({
        from: "2026-03-01",
        to: "2026-03-31",
      });
      expect(
        before.rows.find((row) => row.label === "payable")?.amountMinor,
      ).toBe(0n);
      const created = await postSlip(
        app,
        post(cookie, "/api/slips", {
          filename: "slip.png",
          mime: "image/png",
          bytes_base64: PNG,
        }),
      );
      expect(created.status).toBe(200);
      const slip = (await created.json()) as {
        document_id: string;
        proposal_id: string;
        lang: string;
      };
      expect(slip.lang).toContain("SlipViewer");
      expect(slip.lang).toContain("ProposalCard");
      const document = await readJson(
        getDocument(
          app,
          get(cookie, `/api/documents/${slip.document_id}`),
          slip.document_id,
        ),
      );
      const fields = document.fields as {
        name: string;
        confidence: number;
      }[];
      expect(fields.find((field) => field.name === "Total")?.confidence).toBe(
        0.72,
      );
      expect(
        fields.find((field) => field.name === "Supplier")?.confidence,
      ).toBeGreaterThanOrEqual(0.85);
      const proposal = await readJson(
        getProposal(
          app,
          get(cookie, `/api/proposals/${slip.proposal_id}`),
          slip.proposal_id,
        ),
      );
      const preview = proposal.preview as {
        net_cents: number;
        tax_cents: number;
        total_cents: number;
      };
      expect(preview.net_cents).toBe(Number(extracted.netMinor));
      expect(preview.tax_cents).toBe(Number(extracted.taxMinor));
      expect(preview.total_cents).toBe(Number(extracted.totalMinor));
      expect(
        await app.ctx.ledger.findByReference("expense", "not-yet"),
      ).toBeNull();
      const approved = await postApprove(
        app,
        post(cookie, `/api/proposals/${slip.proposal_id}/approve`, {
          preview_hash: proposal.preview_hash,
        }),
        slip.proposal_id,
      );
      expect(approved.status).toBe(200);
      const result = (await approved.json()) as { status: string };
      expect(result.status).toBe("committed");
      const tax = await app.ctx.ledger.salesTaxLiability({
        from: "2026-03-01",
        to: "2026-03-31",
      });
      expect(
        tax.rows.find((row) => row.label === extracted.taxCode)?.amountMinor,
      ).toBe(-extracted.taxMinor);
    } finally {
      await app.client.close();
    }
  });

  it("reviews a bank file, skips duplicates, and gates bulk approve at 0.90", async () => {
    expect(BULK_APPROVE_MIN_CONFIDENCE).toBe(0.9);
    expect(bulkApproveBlocked([{ confidence: 0.89 }], [])).toBe(true);
    expect(bulkApproveBlocked([{ confidence: 0.9 }], [])).toBe(false);
    expect(
      bulkApproveBlocked([{ confidence: 0.99 }], [{ message: "wait" }]),
    ).toBe(true);
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
    });
    try {
      const cookie = await signInWithOtp(app, EMAIL);
      expect(
        await app.ctx.ledger.listUncategorised(app.books.bankAccountId),
      ).toEqual([]);
      const generic = await postBankImport(
        app,
        post(cookie, "/api/bank-imports", { content: GENERIC }),
      );
      expect(generic.status).toBe(200);
      const genericBody = (await generic.json()) as {
        parsed_count: number;
        new_count: number;
        lang: string;
      };
      expect(genericBody.parsed_count).toBe(1);
      expect(genericBody.new_count).toBe(1);
      expect(genericBody.lang).toContain("ReviewTable");
      const first = await postBankImport(
        app,
        post(cookie, "/api/bank-imports", { content: FNB, profile: "fnb" }),
      );
      expect(first.status).toBe(200);
      const imported = (await first.json()) as {
        proposal_id: string;
        parsed_count: number;
        duplicate_count: number;
        new_count: number;
      };
      expect(imported.parsed_count).toBe(2);
      expect(imported.duplicate_count).toBe(0);
      expect(imported.new_count).toBe(2);
      expect(
        await app.ctx.ledger.listUncategorised(app.books.bankAccountId),
      ).toEqual([]);
      const proposal = await readJson(
        getProposal(
          app,
          get(cookie, `/api/proposals/${imported.proposal_id}`),
          imported.proposal_id,
        ),
      );
      const approved = await postApprove(
        app,
        post(cookie, `/api/proposals/${imported.proposal_id}/approve`, {
          preview_hash: proposal.preview_hash,
        }),
        imported.proposal_id,
      );
      expect(approved.status).toBe(200);
      expect(
        await app.ctx.ledger.listUncategorised(app.books.bankAccountId),
      ).toHaveLength(2);
      const again = await postBankImport(
        app,
        post(cookie, "/api/bank-imports", { content: FNB, profile: "fnb" }),
      );
      expect(again.status).toBe(200);
      const repeat = (await again.json()) as {
        duplicate_count: number;
        new_count: number;
      };
      expect(repeat.duplicate_count).toBe(2);
      expect(repeat.new_count).toBe(0);
    } finally {
      await app.client.close();
    }
  });

  it("shows a VAT201 blocker above the supplier threshold and an EMP201 draft", async () => {
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
    });
    try {
      const cookie = await signInWithOtp(app, EMAIL);
      const code = scriptedSlip(zaPack).taxCode;
      const expected = draftVat201({
        periodStart: "2026-03-01",
        periodEnd: "2026-03-31",
        lines: [
          {
            taxCode: code,
            invoiceDate: "2026-03-10",
            grossMinor: 600_000n,
            evidence: "full",
          },
        ],
      });
      const posted = await postVat201(
        app,
        post(cookie, "/api/returns/vat201", {
          period_start: "2026-03-01",
          period_end: "2026-03-31",
          lines: [
            {
              tax_code: code,
              invoice_date: "2026-03-10",
              gross_cents: 600_000,
              evidence: "full",
            },
          ],
        }),
      );
      expect(posted.status).toBe(200);
      const created = (await posted.json()) as {
        draft_id: string;
        lang: string;
      };
      expect(created.lang).toContain("Vat201View");
      const loaded = await readJson(
        getReturn(
          app,
          get(cookie, `/api/returns/vat201/${created.draft_id}`),
          "VAT201",
          created.draft_id,
        ),
      );
      expect(loaded.blockers).toEqual(
        expected.blockers.map((blocker) => blocker.message),
      );
      const payroll = draftEmp201({
        periodEnd: "2026-03-31",
        payeMinor: 100_000n,
        uifMinor: 2_000n,
        sdlMinor: 1_000n,
      });
      const empPosted = await postEmp201(
        app,
        post(cookie, "/api/returns/emp201", {
          period_end: "2026-03-31",
          paye_cents: 100_000,
          uif_cents: 2_000,
          sdl_cents: 1_000,
        }),
      );
      expect(empPosted.status).toBe(200);
      const emp = (await empPosted.json()) as { draft_id: string };
      const empDraft = await readJson(
        getReturn(
          app,
          get(cookie, `/api/returns/emp201/${emp.draft_id}`),
          "EMP201",
          emp.draft_id,
        ),
      );
      expect(empDraft.due).toBe(payroll.due);
      const fields = empDraft.fields as { id: string; amount_cents: number }[];
      expect(fields.find((field) => field.id === "PAYE")?.amount_cents).toBe(
        100_000,
      );
      expect(fields.find((field) => field.id === "Total")?.amount_cents).toBe(
        Number(payroll.totalMinor),
      );
    } finally {
      await app.client.close();
    }
  });

  it("hides write tools and refuses approve for an accountant", async () => {
    const app = await createWebApp({
      baseURL: BASE,
      secret: SECRET,
      llm: unconfiguredLlm(),
    });
    try {
      const cookie = await signInWithOtp(app, EMAIL);
      const created = await postSlip(
        app,
        post(cookie, "/api/slips", {
          filename: "slip.png",
          mime: "image/png",
          bytes_base64: PNG,
        }),
      );
      const slip = (await created.json()) as { proposal_id: string };
      const proposal = await readJson(
        getProposal(
          app,
          get(cookie, `/api/proposals/${slip.proposal_id}`),
          slip.proposal_id,
        ),
      );
      const saved = await putSettings(
        app,
        post(cookie, "/api/settings", {
          team: [{ email: EMAIL, role: "accountant" }],
        }),
      );
      expect(saved.status).toBe(200);
      const tools = await readJson(getTools(app, get(cookie, "/api/tools")));
      const names = tools.tools as string[];
      expect(names).toContain("report_profit_loss");
      expect(names).toContain("get_audit_log");
      expect(names).toContain("add_note");
      for (const name of HIDDEN_WRITES) {
        expect(names, name).not.toContain(name);
      }
      const approved = await postApprove(
        app,
        post(cookie, `/api/proposals/${slip.proposal_id}/approve`, {
          preview_hash: proposal.preview_hash,
        }),
        slip.proposal_id,
      );
      expect(approved.status).toBe(403);
      const report = await postProxy(
        app,
        post(cookie, "/api/mcp-proxy", {
          name: "report_profit_loss",
          arguments: { from: "2026-03-01", to: "2026-03-31" },
        }),
      );
      expect(report.status).toBe(200);
      const denied = await postProxy(
        app,
        post(cookie, "/api/mcp-proxy", {
          name: "create_invoice",
          arguments: {},
        }),
      );
      expect(denied.status).toBe(403);
      const audit = await readJson(getAudit(app, get(cookie, "/api/audit")));
      expect((audit.events as unknown[]).length).toBeGreaterThan(0);
    } finally {
      await app.client.close();
    }
  });
});

async function readJson(
  pending: Promise<Response>,
): Promise<Record<string, unknown>> {
  const response = await pending;
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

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
