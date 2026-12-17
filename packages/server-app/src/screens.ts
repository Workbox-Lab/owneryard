import { randomUUID } from "node:crypto";

import { draftEmp201, draftVat201 } from "@tallyhand/country-za";
import { runTool } from "@tallyhand/mcp-server";

import { scriptedSlip } from "./scripted-slip.js";
import type { StoredReturn } from "./stores.js";
import {
  bindCaller,
  ensureOwner,
  readSession,
  type WebApp,
} from "./runtime.js";

const MAX_SLIP_BYTES = 1_500_000;

/** Stores a slip image and proposes the scripted expense. Nothing is posted. */
export async function postSlip(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const filename = fileName(body.filename);
  if (filename instanceof Response) {
    return filename;
  }
  const mime =
    typeof body.mime === "string" && body.mime.length > 0
      ? body.mime
      : "application/octet-stream";
  const bytes = decodeBytes(body.bytes_base64);
  if (bytes instanceof Response) {
    return bytes;
  }
  const extracted = scriptedSlip(app.ctx.pack);
  const documentId = randomUUID();
  const image = mime.startsWith("image/")
    ? `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`
    : undefined;
  app.documents.set(documentId, {
    document_id: documentId,
    fields: extracted.fields,
    filename,
    mime,
    bytes,
    ...(image !== undefined ? { image_url: image } : {}),
  });
  const result = await runTool(app.ctx, "record_expense_from_slip", {
    document_id: documentId,
    paid_from_account_id: app.books.bankAccountId,
    overrides: {
      date: extracted.date,
      supplier: extracted.supplier,
      total_cents: numberOf(extracted.totalMinor),
      vat_cents: numberOf(extracted.taxMinor),
      tax_code: extracted.taxCode,
      account_id: app.books.expenseAccountId,
      description: extracted.supplier,
    },
  });
  if (result.isError === true) {
    app.documents.delete(documentId);
    return json({ error: toolMessage(result.structuredContent) }, 400);
  }
  const proposalId = result.structuredContent.proposal_id;
  if (typeof proposalId !== "string") {
    return json({ error: "The slip did not become a proposal" }, 500);
  }
  return json({
    document_id: documentId,
    proposal_id: proposalId,
    lang: slipLang(documentId, proposalId),
  });
}

/** The slip fields and optional image. */
export async function getDocument(
  app: WebApp,
  request: Request,
  id: string,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const stored = app.documents.get(id);
  if (stored === undefined) {
    return json({ error: "Document not found" }, 404);
  }
  return json({
    document_id: stored.document_id,
    fields: stored.fields,
    ...(stored.image_url !== undefined ? { image_url: stored.image_url } : {}),
  });
}

/** Proposes a bank import. A second upload of the same lines is marked duplicate. */
export async function postBankImport(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  if (typeof body.content !== "string" || body.content.trim().length === 0) {
    return json({ error: "content is required" }, 400);
  }
  const profile = typeof body.profile === "string" ? body.profile.trim() : "";
  const result = await runTool(app.ctx, "import_bank_csv", {
    bank_account_id: app.books.bankAccountId,
    upload_id: randomUUID(),
    content: body.content,
    ...(profile.length > 0
      ? { profile }
      : {
          column_map: {
            date: "Date",
            description: "Description",
            amount: "Amount",
            date_order: "YMD",
            decimal_mark: ".",
            has_header: true,
          },
        }),
  });
  if (result.isError === true) {
    return json({ error: toolMessage(result.structuredContent) }, 400);
  }
  const proposalId = result.structuredContent.proposal_id;
  const preview = result.structuredContent.preview;
  if (typeof proposalId !== "string" || !isRecord(preview)) {
    return json({ error: "The import did not become a proposal" }, 500);
  }
  return json({
    proposal_id: proposalId,
    parsed_count: preview.parsed_count,
    duplicate_count: preview.duplicate_count,
    new_count: preview.new_count,
    lang: `root = Screen("Bank import", [review])\nreview = ReviewTable(${JSON.stringify(proposalId)})`,
  });
}

/** Drafts a VAT201 from the posted lines. Nothing is filed. */
export async function postVat201(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const periodStart = text(body.period_start);
  const periodEnd = text(body.period_end);
  if (periodStart === undefined || periodEnd === undefined) {
    return json({ error: "period_start and period_end are required" }, 400);
  }
  if (!Array.isArray(body.lines) || body.lines.length === 0) {
    return json({ error: "lines are required" }, 400);
  }
  const lines = [];
  for (const item of body.lines) {
    if (!isRecord(item)) {
      return json({ error: "A VAT line is not an object" }, 400);
    }
    const taxCode = text(item.tax_code);
    const invoiceDate = text(item.invoice_date);
    const gross = cents(item.gross_cents);
    const evidence = evidenceOf(item.evidence);
    if (
      taxCode === undefined ||
      invoiceDate === undefined ||
      gross === undefined ||
      evidence === undefined
    ) {
      return json({ error: "A VAT line is incomplete" }, 400);
    }
    const supplier = text(item.supplier_vat_number);
    lines.push({
      taxCode,
      invoiceDate,
      grossMinor: BigInt(gross),
      evidence,
      ...(supplier !== undefined ? { supplierVatNumber: supplier } : {}),
    });
  }
  let draft;
  try {
    draft = draftVat201({ periodStart, periodEnd, lines });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid draft";
    return json({ error: message }, 400);
  }
  const stored = storeReturn(app, {
    kind: "VAT201",
    fields: draft.fields.map((field) => ({
      id: field.id,
      amount_cents: numberOf(field.amountMinor),
    })),
    blockers: draft.blockers.map((blocker) => blocker.message),
    warnings: [...draft.warnings],
  });
  return json({
    draft_id: stored.draft_id,
    lang: `root = Screen("VAT201", [vat])\nvat = Vat201View(${JSON.stringify(stored.draft_id)})`,
  });
}

/** Drafts an EMP201 from typed payroll totals. Nothing is filed. */
export async function postEmp201(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const periodEnd = text(body.period_end);
  const paye = cents(body.paye_cents);
  const uif = cents(body.uif_cents);
  const sdl = cents(body.sdl_cents);
  if (
    periodEnd === undefined ||
    paye === undefined ||
    uif === undefined ||
    sdl === undefined
  ) {
    return json({ error: "Payroll totals are incomplete" }, 400);
  }
  let draft;
  try {
    draft = draftEmp201({
      periodEnd,
      payeMinor: BigInt(paye),
      uifMinor: BigInt(uif),
      sdlMinor: BigInt(sdl),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid draft";
    return json({ error: message }, 400);
  }
  const stored = storeReturn(app, {
    kind: "EMP201",
    fields: [
      { id: "PAYE", amount_cents: numberOf(draft.payeMinor) },
      { id: "UIF", amount_cents: numberOf(draft.uifMinor) },
      { id: "SDL", amount_cents: numberOf(draft.sdlMinor) },
      { id: "Total", amount_cents: numberOf(draft.totalMinor) },
    ],
    blockers: [],
    warnings: [],
    due: draft.due,
  });
  return json({
    draft_id: stored.draft_id,
    lang: `root = Screen("EMP201", [emp])\nemp = Emp201View(${JSON.stringify(stored.draft_id)})`,
  });
}

/** One stored return, for Vat201View or Emp201View. */
export async function getReturn(
  app: WebApp,
  request: Request,
  kind: "VAT201" | "EMP201",
  id: string,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const stored = app.returns.get(id);
  if (stored === undefined || stored.kind !== kind) {
    return json({ error: "Draft not found" }, 404);
  }
  return json({
    draft_id: stored.draft_id,
    fields: stored.fields,
    blockers: stored.blockers,
    warnings: stored.warnings,
    ...(stored.due !== undefined ? { due: stored.due } : {}),
  });
}

/** Audit events the signed-in person may read. */
export async function getAudit(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const actor = url.searchParams.get("actor");
  const kind = url.searchParams.get("kind");
  const events = app.ctx.audit
    .read(app.ctx.businessId)
    .events.filter((event) => {
      const day = event.body.at.slice(0, 10);
      if (from !== null && from.length > 0 && day < from) {
        return false;
      }
      if (to !== null && to.length > 0 && day > to) {
        return false;
      }
      if (actor !== null && actor.length > 0 && event.body.actorId !== actor) {
        return false;
      }
      if (kind !== null && kind.length > 0 && event.body.kind !== kind) {
        return false;
      }
      return true;
    })
    .map((event) => ({
      at: event.body.at,
      actor_id: event.body.actorId,
      kind: event.body.kind,
      hash: event.hash,
    }));
  return json({ events });
}

/** Tool names listed for the signed-in role. */
export async function getTools(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const listed = await app.client.listTools();
  return json({ tools: listed.tools.map((tool) => tool.name) });
}

/** Tax codes on the ledger, so a return form does not invent one. */
export async function getTaxCodes(
  app: WebApp,
  request: Request,
): Promise<Response> {
  const denied = await signedIn(app, request);
  if (denied !== undefined) {
    return denied;
  }
  const rates = await app.ctx.ledger.listTaxRates();
  return json({
    codes: rates.map((rate) => ({
      code: rate.code,
      direction: rate.direction,
    })),
  });
}

function storeReturn(
  app: WebApp,
  draft: Omit<StoredReturn, "draft_id">,
): StoredReturn {
  const stored: StoredReturn = { draft_id: randomUUID(), ...draft };
  app.returns.set(stored.draft_id, stored);
  return stored;
}

function slipLang(documentId: string, proposalId: string): string {
  return [
    `root = Screen("Slip", [slip, card])`,
    `slip = SlipViewer(${JSON.stringify(documentId)}, ${JSON.stringify(proposalId)})`,
    `card = ProposalCard(${JSON.stringify(proposalId)})`,
  ].join("\n");
}

async function signedIn(
  app: WebApp,
  request: Request,
): Promise<Response | undefined> {
  const user = await readSession(app, request);
  if (user === undefined) {
    return json({ error: "Sign in required" }, 401);
  }
  ensureOwner(app, user);
  bindCaller(app, user);
  return undefined;
}

async function readBody(
  request: Request,
): Promise<Record<string, unknown> | Response> {
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return json({ error: "Expected an object" }, 400);
    }
    return body;
  } catch {
    return json({ error: "Expected JSON" }, 400);
  }
}

function fileName(value: unknown): string | Response {
  if (typeof value !== "string" || value.trim().length === 0) {
    return json({ error: "filename is required" }, 400);
  }
  const name = value.trim().split(/[/\\]/).pop();
  if (name === undefined || name.length === 0) {
    return json({ error: "filename is required" }, 400);
  }
  return name;
}

function decodeBytes(value: unknown): Uint8Array | Response {
  if (typeof value !== "string" || value.length === 0) {
    return json({ error: "bytes_base64 is required" }, 400);
  }
  const compact = value.replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    return json({ error: "bytes_base64 is not base64" }, 400);
  }
  const bytes = Buffer.from(compact, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SLIP_BYTES) {
    return json({ error: "Slip file is empty or too large" }, 400);
  }
  return bytes;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim().length === 0) {
    return undefined;
  }
  return value.trim();
}

function cents(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return undefined;
  }
  return value;
}

function evidenceOf(
  value: unknown,
): "full" | "abridged" | "till" | "none" | undefined {
  switch (value) {
    case "full":
    case "abridged":
    case "till":
    case "none":
      return value;
    default:
      return undefined;
  }
}

function numberOf(minor: bigint): number {
  if (
    minor > BigInt(Number.MAX_SAFE_INTEGER) ||
    minor < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new Error("Amount does not fit a JSON integer");
  }
  return Number(minor);
}

function toolMessage(body: Record<string, unknown>): string {
  return typeof body.message === "string" ? body.message : "The tool failed";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}
