# Connect an agent

The same tools run in the web app, on WhatsApp, and behind an MCP server. A
write becomes a proposal. It is not posted until a person approves it in a
channel that is allowed to approve.

The standalone MCP process uses an in-memory ledger. It does not open the
Postgres database and it does not hold the Bigcapital API key. Use it to
connect an agent and to read the in-memory books. The public resource is the
web app's `/mcp`, which uses OAuth. Approve real ledger changes in the web app
unless that business turns on in-agent approval.

## stdio

The command is `npx owneryard-mcp`. The binary name follows the product name:
lowercase, then `-mcp`. From a checkout, build first, then run that bin:

```bash
pnpm --filter @tallyhand/mcp build
LEDGER_CURRENCY=ZAR ORG_NAME="Thandi Signs" MCP_ROLE=owner npx owneryard-mcp
```

`npx` uses the local bin after the build. `LEDGER_CURRENCY` must be a 3-letter
code. `MCP_ROLE` is `owner`, `staff`, or `accountant`. The package bin is
`owneryard-mcp` and points at `dist/stdio.js`.

A Claude Desktop config looks like this. Set the working directory to the
repository root after the build, so `npx` finds the local bin:

```json
{
  "mcpServers": {
    "owneryard": {
      "command": "npx",
      "args": ["owneryard-mcp"],
      "env": {
        "LEDGER_CURRENCY": "ZAR",
        "ORG_NAME": "Thandi Signs",
        "MCP_ROLE": "owner"
      }
    }
  }
}
```

`Thandi Signs` is the fictional demo shop. Use your own business name when you
are not recording a demo.

## HTTP

The compose MCP service listens on port 3100 inside the network. It is not
published on the host. From another container, the URL is
`http://mcp:3100/mcp`. Send `Authorization: Bearer <MCP_TOKEN>`. A missing or
wrong token gets `401`.

Compose sets `LEDGER_CURRENCY` to `ZAR` unless `.env` sets another 3-letter
code. That value selects the in-memory books. It does not select the Bigcapital
organisation.

The web app's `/api/mcp-proxy` only forwards read-only tools, and only for a
signed-in session.

## Public OAuth

`POST /mcp` on the web origin without a bearer token returns `401`. The
`WWW-Authenticate` header's `resource_metadata` parameter points at
`/.well-known/oauth-protected-resource/mcp`.
`/.well-known/oauth-protected-resource` lists the authorization server, which
is this app's `/api/auth`. The flow is OAuth 2.1 with PKCE `S256`.
Clients are Client ID Metadata Documents, or public clients created on
`/clients`. Consent is `/consent`. Set `MCP_PUBLIC_URL` to the public resource
URL, for example `https://books.example.co.za/mcp`. Access tokens are issued
for that audience.

`approve_proposal` is absent from the external tool list until Settings sets
agent approval to elicitation or an MCP app. The modes are `out_of_band`,
`elicitation`, and `mcp_app`. The default is out of band, which means approval
stays in the web app.

## Proposal card

`create_invoice` results set `_meta.ui.resourceUri` to
`ui://tallyhand/proposal-card`. That resource is one HTML file with MIME type
`text/html;profile=mcp-app`. It renders the same ProposalCard as the web app.
Money on the card uses the host country pack's formatter. Approve asks the
host to call `approve_proposal` with the proposal id and the preview hash. The
button does not write the ledger.

## ChatGPT and Claude on the web

Claude's docs describe custom connectors. OpenAI's help centre article
"Connecting custom MCP servers in ChatGPT" describes custom MCP for Business,
Enterprise, and Edu workspaces. The article's date was not shown when the
build plan recorded it (plan source [S24]). Point those clients at the public
`/mcp` URL. Do not put `MCP_TOKEN` in a shared or hosted client. This release
does not call Claude or ChatGPT.
