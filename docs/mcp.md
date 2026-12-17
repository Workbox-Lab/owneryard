# Connect an agent

The same tools run in the web app, on WhatsApp, and behind an MCP server. A
write becomes a proposal. It is not posted until a person approves it in a
channel that is allowed to approve.

Two transports exist in this release. Both of the standalone MCP processes use
an in-memory ledger. They do not open the Postgres database and they do not
hold the Bigcapital API key. Use them to connect an agent and to read the
in-memory books. Approve real ledger changes in the web app. Remote OAuth, and
an MCP server that sits on the Postgres books, are later work.

## stdio

Build the server, then run the command named from the product:

```bash
pnpm --filter @tallyhand/mcp build
LEDGER_CURRENCY=ZAR ORG_NAME="Thandi Signs" MCP_ROLE=owner node apps/mcp/dist/stdio.js
```

`LEDGER_CURRENCY` must be a 3-letter code. `MCP_ROLE` is `owner`, `staff`, or
`accountant`. The package bin name is `owneryard-mcp` and points at
`dist/stdio.js`.

A Claude Desktop config looks like this, with the path on your machine:

```json
{
  "mcpServers": {
    "owneryard": {
      "command": "node",
      "args": ["/absolute/path/to/owneryard/apps/mcp/dist/stdio.js"],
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

## ChatGPT and Claude on the web

Claude's docs describe custom connectors. OpenAI's help centre article
"Connecting custom MCP servers in ChatGPT" describes custom MCP for Business,
Enterprise, and Edu workspaces. The article's date was not shown when the
build plan recorded it (plan source [S24]). This release has no OAuth consent
screen and no public MCP resource metadata. Do not put `MCP_TOKEN` in a shared
or hosted client. Wait for the OAuth work, or use stdio on a machine you
control.
