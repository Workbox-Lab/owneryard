# Owneryard

**Your books, by conversation.** Open-source AI bookkeeper for South African
SMEs. Ask, review, approve. Web, WhatsApp, or any MCP agent.

An open, self-hostable alternative to QuickBooks and Xero for SA small
businesses, built around approvals, VAT201 drafts and WhatsApp slips.

You ask for an invoice, send a slip, or ask how the month went. Owneryard builds
the screen for that job. A change to the books is a preview until someone who is
allowed to taps **Approve**. The action is written to a hash chain. The same
tools are available in the web app, on WhatsApp, and through MCP. The ledger is
Bigcapital, running as a separate service. This repository is MIT.

The product name lives in `PRODUCT_NAME` in
[`packages/config`](packages/config). It stays Owneryard. Packages stay in the
`@tallyhand` scope.

The four demo recordings are not in the tree yet. The shot list, using the
fictional shop Thandi Signs only, is [docs/demo-gifs.md](docs/demo-gifs.md).

## How it works

```mermaid
flowchart LR
  ask[Ask in the web app, WhatsApp, or an MCP client]
  preview[Preview card]
  approve[Person approves]
  books[Bigcapital ledger]
  ask --> preview --> approve --> books
```

The model can propose. It cannot approve, and it is not given the approve tools.
The card loads the stored preview from the server, so the model does not type
the amount. Staff can approve up to a limit. An accountant can read reports and
the audit log.

The browser screens live in `packages/web-ui`. They call an `ApiClient`; the web
host points that client at the same origin with the cookie session. The HTTP
handlers live in `packages/server-app`, and `apps/web` mounts them.
`GET /api/health` is unauthenticated and returns the product name, the package
version, and the API version. Money on the screens uses the country pack's
formatter.

The desktop shell is `apps/desktop` (Tauri and Vite). On first launch it asks
you to connect to a server or to use this computer. Connect mode checks
`GET /api/health` before it opens the sign-in page, then loads that server in
the window. Native commands are granted only to that server's origin. When the
server does not answer, the last read-only screens stay on screen and approve
and propose stay off. Named secrets are saved with `secrets_get`, `secrets_set`,
and `secrets_delete`. On Linux they go to Secret Service when that service is
running, and otherwise to a passphrase-encrypted file. The shell cannot list
every secret. Optional browser sign-in opens the system browser and accepts a
callback at `{product name, lowercased}://auth/callback`. Local mode starts a
loopback sidecar with `node` and `packages/local-backend`. That process serves
proposals, the audit chain, and a job table on `127.0.0.1`. When Docker is
running it also starts the pinned Bigcapital compose
(`bigcapitalhq/server:v0.25.52` and `bigcapitalhq/webapp:v0.25.52`, with no
watchtower) and talks to that service over HTTP. When Docker is missing, local
mode says so and does not start another ledger. Approving the setup proposal
needs a Bigcapital API key saved as `bigcapital-api-key`. Money stays on the
country-pack formatter. Local mode also looks for Ollama at `127.0.0.1:11434`
and lets you pick an installed model. If Ollama is missing, the local settings
screen explains how to install it. The app does not bundle Ollama, does not
download a model, and does not switch to a cloud provider. Ledger limits are in
[docs/desktop-local-ledger.md](docs/desktop-local-ledger.md). Model limits are
in [docs/desktop-local-models.md](docs/desktop-local-models.md). The shell can
check for a signed update. With no update key or no feed, it installs nothing.
Local mode waits for a proposal commit to finish and writes a backup first.
Details are in [docs/desktop-updater.md](docs/desktop-updater.md).
`pnpm --filter @tallyhand/local-backend sea` runs `node --build-sea`; the blob
cannot see PGlite's wasm, so the shell does not launch that binary. Desktop
builds stay unsigned for local testing until certificate spend is approved.
Production signing fails closed without credentials. Details are in
[docs/desktop-signing.md](docs/desktop-signing.md). The choice of a remote page
over a bundled UI is in
[docs/desktop-connect-spike.md](docs/desktop-connect-spike.md).

## Docker quickstart

Postgres 18.7, Redis 8, the web app, MCP, and the worker:

```bash
cp .env.example .env
# Set POSTGRES_PASSWORD, MASTER_KEY, BETTER_AUTH_SECRET,
# INTERNAL_JWT_SECRET, and MCP_TOKEN.
# Write that same password into DATABASE_URL. env_file does not expand ${...}.
docker compose --env-file .env -f docker/compose.yml up -d
pnpm install
pnpm tallyhand setup
```

`pnpm tallyhand setup` runs migrations, creates the owner, asks for the
Bigcapital URL and API key, checks `GET /api/organization/current`, and seeds
South African tax rates and accounts. If that organisation is not ZAR, it stops
before those ledger writes.

Optional files, still pinned, still separate:

```bash
docker compose --env-file .env -f docker/compose.yml -f docker/compose.bigcapital.yml --env-file docker/bigcapital.env up -d
docker compose --env-file .env -f docker/compose.yml --profile whatsapp up -d
docker compose --env-file .env -f docker/compose.yml -f docker/compose.ollama.yml up -d
```

Details, backups, and the fictional demo seed are in
[docs/self-hosting.md](docs/self-hosting.md).

## Connect an agent

The standalone MCP server is an in-memory host. It does not open Postgres and it
does not hold the Bigcapital key. The public resource is the web app's `/mcp`,
with OAuth 2.1 and PKCE. Approve ledger changes in the web app unless that
business enables in-agent approval.

```bash
pnpm --filter @tallyhand/mcp build
LEDGER_CURRENCY=ZAR ORG_NAME="Thandi Signs" MCP_ROLE=owner npx owneryard-mcp
```

HTTP is `http://mcp:3100/mcp` on the compose network, with
`Authorization: Bearer <MCP_TOKEN>`. Steps for Claude Desktop and the limit on
hosted ChatGPT connectors are in [docs/mcp.md](docs/mcp.md).

## Approvals

A write tool returns a proposal. The preview hash is stored with it. Approval
sends that hash again. The role and the channel have to allow it. Over the staff
limit, or over the WhatsApp maximum, the reply is to review it on the web. The
audit log is append-only.

## South African features

These live in `packages/country-za`, not in the database schema:

- 15% VAT, and tax codes for standard, zero-rated, exempt, and non-supplies, on
  both the sales and the input side
- Rand formatting
- Tax-invoice checks, including the R5 000 and R50 evidence lines
- A VAT201 draft on the invoice basis, with blockers when the evidence is not
  enough, and an EMP201 draft from payroll totals you type
- Due dates moved off weekends and the 2026–2027 public holidays in the pack
- CSV and OFX import profiles for South African banks

Nothing is sent to SARS. Fuel-levy goods such as petrol and diesel are
zero-rated in the guide this project read, so the demo slip is a hardware store,
not fuel. Limits and the citation are in [docs/vat201.md](docs/vat201.md). This
is not tax advice: [docs/faq.md](docs/faq.md).

## Open core

| Capability                                                       | MIT, self-host                              | Hosted SA edition                                              |
| ---------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------- |
| MCP tools, approvals, audit log, roles                           | Yes                                         | Yes                                                            |
| Web app, WhatsApp bot with your own WhatsApp account             | Yes                                         | Yes, and the hosted edition can provide the number             |
| Bigcapital adapter, CSV/OFX import, slip reading with your model | Yes                                         | Yes, models included up to a cap that is not set               |
| VAT201 and EMP201 drafts, deadline reminders                     | Yes                                         | Yes                                                            |
| Public MCP OAuth on `/mcp`, and stdio (`npx owneryard-mcp`)      | Yes. The standalone process is in-memory    | Same                                                           |
| Desktop app, Connect and Local                                   | Planned, MIT, no desktop-only paid features | Connect to hosted                                              |
| Live bank feeds                                                  | No                                          | Planned                                                        |
| SARS submission                                                  | No                                          | Later, if SARS allows the interface and the return is in scope |
| Payroll calculation                                              | No                                          | Later                                                          |
| Managed backups, uptime, SA residency                            | No                                          | Planned                                                        |
| Accountant access                                                | Read-only role                              | Practice view is the paid edition                              |
| Support                                                          | Community                                   | Paid edition                                                   |

Hosted prices are not decided and are not listed here. Paid code belongs in a
separate private repository. This repo keeps the extension points, not that
code.

## Bigcapital

Bigcapital is a separate AGPL-3.0 program. `docker/compose.bigcapital.yml` only
pulls its published images at `v0.25.52`. Owneryard does not include or modify
Bigcapital's code. There is no Watchtower service in that file. See
[NOTICE.md](NOTICE.md).

`packages/ledger-beancount` is a file-only spike. It writes a plain `.beancount`
file and is not connected to the desktop app. The parity note is
[docs/ledger-beancount-spike.md](docs/ledger-beancount-spike.md).

## Security

Report a vulnerability to team@workboxlab.com. Do not open a public issue for a
secret. Policy: [SECURITY.md](SECURITY.md). Design notes, including POPIA for a
future hosted service: [docs/security.md](docs/security.md).

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). A useful first change is a bank export
profile with an anonymised fixture. The issue template is "Bank export profile".
Labels are listed in `labels.json`. Someone with access to the GitHub repo still
has to create those labels.

## Roadmap

- Kenya, as a future country pack: eTIMS, M-Pesa statement import, and that
  country's VAT. It is not started. Those facts have to be checked before any of
  that code is written.
- Bank feeds, payroll calculation, and SARS submission, on the hosted edition,
  after the open questions in the build plan are answered.
- The MCP Apps proposal card is `ui://tallyhand/proposal-card`. Approve on that
  card asks the host to call `approve_proposal`.
- Connect mode loads a server in the desktop window. Local mode keeps books on
  this computer. The window does not bundle the web UI.

## Develop

- Node.js `>=26.14 <27` (26.14.0)
- pnpm 12.28.0 (`packageManager` in `package.json`)

```bash
pnpm install
pnpm check
pnpm tallyhand setup
pnpm --filter @tallyhand/db build && pnpm --filter @tallyhand/db db:seed
```

`pnpm check` runs lint, typecheck, unit tests, and build. On pnpm 12, `pnpm ci`
is a clean frozen install, not the check suite.

The web app needs `BETTER_AUTH_SECRET` of at least 32 characters. The sign-in
code is written to `WEB_OTP_FILE` when that variable is set. This build does not
send mail. `pnpm --filter @tallyhand/web dev` starts the shell. The component
gallery is `pnpm --filter @tallyhand/ui-library gallery`.

The Bigcapital contract tests talk to a real server. Start the pinned stack with
`docker compose -f packages/testing/compose.bigcapital.yml up -d` and leave
`BIGCAPITAL_URL` unset to use `http://127.0.0.1:3000`. The image tag is pinned.
It is never `latest`.

There is no GitHub Actions workflow in this repository.
