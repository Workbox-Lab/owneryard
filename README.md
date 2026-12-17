# Owneryard

**Your books, by conversation.** Open-source AI bookkeeper for South African
SMEs. Ask, review, approve. Web, WhatsApp, or any MCP agent.

An open, self-hostable alternative to QuickBooks and Xero for SA small
businesses, built around approvals, VAT201 drafts and WhatsApp slips.

Owneryard is the product name. It lives in `PRODUCT_NAME` in
[`packages/config`](packages/config). This repository is MIT. Bigcapital is a
separate AGPL-3.0 program. `docker/compose.bigcapital.yml` only pulls its
published images. Owneryard does not include or modify its code. See
[NOTICE.md](NOTICE.md) and [docs/self-hosting.md](docs/self-hosting.md).

`packages/core` keeps money as integer minor units and does not name a currency.
Rand formatting, 15% VAT, tax codes, and SA invoice rules live in
`packages/country-za`. `packages/db` stores those amounts as integer minor
units. The schema does not name a currency or a tax code; a seed copies them
from a country pack. A proposal stays pending until an authorized approval, and
the audit log is a hash chain. `packages/ledger` is the ledger port: an
in-memory adapter that stores integer minor units and takes its currency and tax
rates from the caller. `packages/ledger-bigcapital` is an HTTP adapter for an
unmodified Bigcapital server. `packages/mcp-server` registers the MCP tools and
filters them by role. Write tools return proposals and do not post to the ledger
until a person approves. `import_bank_csv` parses CSV and OFX in
`packages/bank-import` and still only creates a proposal. Bank layouts,
including the South African ones, are data, so another country can add profiles
without rewriting the parser. `packages/llm` sends chat, vision, and
transcription through OpenAI-compatible, Anthropic, or Ollama routes. Model ids
and keys stay in configuration. `packages/extract` turns a slip into structured
fields and checks confidence and totals. VAT rates and the fuel zero-rating rule
live in `packages/country-za`. That package also drafts VAT201 on an invoice
basis and EMP201 from payroll totals the caller types, and it moves those due
dates off weekends and the 2026–2027 public holidays. Nothing is sent to SARS.
`packages/agent` lists tools with the MCP client, builds the OpenUI library
prompt, and streams OpenUI Lang. It parses that text with `createParser`,
repairs it once, and otherwise stores a fallback screen. Tests use a scripted
model. The agent does not approve proposals. `packages/ui-library` is the OpenUI
component library. `ProposalCard` takes only a proposal id and loads the
canonical preview from the server, so the model does not type amounts. Approve,
reject, and the other custom actions are delivered to the host. A gallery page
in that package renders the components. `record_expense_from_slip` still only
creates a proposal. A live model probe runs only when a key is configured.
`approve_proposal` and `reject_proposal` are not listed to models. `apps/mcp`
hosts those tools over Streamable HTTP at `/mcp`, and it ships a stdio command
named from `PRODUCT_NAME`. The stdio command uses the in-memory ledger. Set
`LEDGER_CURRENCY` to a 3-letter code. Money on screen goes through the active
country pack's formatter. `apps/web` is the shell: sign in with an email code,
ask on the home page, approve in the inbox, and save the ledger, model routes,
and team under Settings. `/api/mcp-proxy` only forwards read-only tools. The
invoice-by-chat check uses a scripted model. Slip review, bank import review,
VAT201, and EMP201 are pages in the same shell. An accountant sees reports and
the audit log, and the approve buttons stay hidden. `apps/worker` runs the
background jobs: media download, slip extraction, speech-to-text, bank-file
parsing, proposal expiry, post-commit verification, and deadline reminders. A
reminder is recorded and is not sent. Returns are not filed. The job tests do
not need Redis. `apps/whatsapp` checks the webhook signature, keeps one copy of
each message id, and links a number when the code arrives from that number. An
unknown number gets one fixed reply. Status events store the pricing category
and type. Replies are recorded from fixtures. Nothing is sent to a network.
`packages/wa-cards` renders a proposal card and an edit list from those
fixtures. An owner tap commits. A staff tap over the limit, and an amount over
the WhatsApp maximum, say to review on the web. A voice note uses a fake
transcript. Outside the 24-hour window only a template send is kept. Card state
is stored in Postgres. The template registry is JSON and is not submitted. Start
the web app with `BETTER_AUTH_SECRET` set (at least 32 characters) and
`pnpm --filter @tallyhand/web dev`. The component gallery is still
`pnpm --filter @tallyhand/ui-library gallery`.

## Prerequisites

- Node.js `>=26.14 <27` (26.14.0)
- pnpm 12.28.0 (`packageManager` in `package.json`)

## Scripts

```bash
pnpm install
pnpm check
pnpm tallyhand setup
```

`pnpm tallyhand setup` runs migrations, creates the owner, asks for the
Bigcapital URL and API key, checks `GET /api/organization/current`, and seeds
South African tax rates and accounts. Self-host commands, the optional
Bigcapital and Ollama compose files, and backups are in
[docs/self-hosting.md](docs/self-hosting.md).

`pnpm check` runs lint, typecheck, unit tests, and build.

The Bigcapital contract tests talk to a real server. Start the pinned stack with
`docker compose -f packages/testing/compose.bigcapital.yml up -d` and leave
`BIGCAPITAL_URL` unset to use `http://127.0.0.1:3000`. The image tag is pinned.
It is never `latest`.

On pnpm 12, `pnpm ci` is the package manager's clean frozen install. It does not
run the checks. Run `pnpm check` locally before opening a pull request.
