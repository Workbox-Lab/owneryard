/** Screen A from the plan: the model passes a proposal id and no amounts. */
export const SCREEN_A = `root = Screen("New invoice for Acme (Pty) Ltd", [note, card, more])
note = Callout("info", "I found Acme (Pty) Ltd in your customers. Check the invoice and approve to save it to your books.")
card = ProposalCard("p_7Kq2")
more = FollowUps(["Send it to Acme by email once approved", "Show Acme's unpaid invoices", "Change due date to 14 days"])`;

/** Screen B with literal cents so the gallery does not wait on a tool. */
export const SCREEN_B = `root = Screen("November vs October", [kpis, trend, table, tips])
kpis = KpiRow([Kpi("Income", 100000, null, "October was 90000"), Kpi("Expenses", 40000), Kpi("Net profit", 60000)])
trend = Chart("bar", ["October", "November"], [{name: "Income", values_cents: [90000, 100000]}, {name: "Expenses", values_cents: [45000, 40000]}], "Income vs expenses")
table = MoneyTable([{key: "account", label: "Account", type: "text"}, {key: "current_cents", label: "Nov", type: "money"}, {key: "previous_cents", label: "Oct", type: "money"}], [{account: "Income", current_cents: 100000, previous_cents: 90000}, {account: "Expenses", current_cents: 40000, previous_cents: 45000}])
tips = FollowUps(["Which expenses grew most?", "Draft my VAT201", "Show overdue invoices"])`;

/**
 * Screen B's live query. Defaults match `report_profit_loss`: `reportBody`
 * plus `basis` and `comparison` (`from`, `to`, and the same report body).
 * The tool does not return `income_cents`.
 */
export const SCREEN_B_QUERY = `root = Screen("November vs October", [table, tips])
pl = Query("report_profit_loss", {from: "2026-11-01", to: "2026-11-30", compare: "previous_period"}, {title: "", currency: "", rows: [], basis: "accrual", comparison: {from: "", to: "", title: "", currency: "", rows: []}})
table = MoneyTable([{key: "label", label: "Account", type: "text"}, {key: "amount_cents", label: "Amount", type: "money"}], pl.rows)
tips = FollowUps(["Which expenses grew most?", "Draft my VAT201", "Show overdue invoices"])`;

/** The components that screen A and B do not already show. */
export const SCREEN_REST = `root = Screen("Library", [section, list, invoice, editor, review, slip, picker, vat, emp, deadlines, audit, fallback])
section = Section("Notes", [body, warn], true)
body = Text("A **short** note.")
warn = Callout("warn", "Check this line.")
list = ProposalList("pending", "create_invoice")
invoice = InvoicePreview("p_7Kq2")
editor = InvoiceEditor("p_edit")
review = ReviewTable("p_review")
slip = SlipViewer("doc_slip", "p_7Kq2")
picker = CustomerPicker("Acme", [{customer_id: "cus_1", label: "Acme (Pty) Ltd", hint: "Existing customer"}])
vat = Vat201View("vat_1")
emp = Emp201View("emp_1")
deadlines = DeadlineList([{kind: "VAT", due: "2026-04-24"}])
audit = AuditTimeline({from: "2026-03-01", to: "2026-03-31"})
fallback = FallbackMessage("This is the fallback.")`;

export const COMPONENT_NAMES = [
  "Screen",
  "Section",
  "Text",
  "Callout",
  "Kpi",
  "KpiRow",
  "MoneyTable",
  "Chart",
  "ProposalCard",
  "ProposalList",
  "InvoicePreview",
  "InvoiceEditor",
  "ReviewTable",
  "SlipViewer",
  "CustomerPicker",
  "Vat201View",
  "Emp201View",
  "DeadlineList",
  "AuditTimeline",
  "FollowUps",
  "FallbackMessage",
] as const;

export const ACTION_NAMES = [
  "Approve",
  "Reject",
  "EditProposal",
  "Ask",
  "OpenDocument",
  "Export",
] as const;
