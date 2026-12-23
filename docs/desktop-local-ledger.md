# Desktop local ledger

Local mode keeps the loopback sidecar from the previous desktop milestone.
When `docker info` succeeds for the account running the app, the shell starts
the pinned compose file `docker/compose.bigcapital.yml` as project
`tallyhand-local`. The server and web images are `v0.25.52`. The file has no
watchtower service. The proxy is published on `127.0.0.1` only. Owneryard talks
to that process over HTTP. It does not link Bigcapital's code.

The setup proposal stays pending until it is approved. Approval creates the
country pack's tax rates and accounts through the HTTP adapter and stores the
ledger ids. Amounts on the proposal still use the country-pack formatter.

If Docker is missing, not running, or not usable by this account, local mode
says so. It does not start a file ledger. The setup proposal then fails with
"The local ledger is not connected" and writes nothing.

An invoice proposal can still be approved on this computer. That approval
sets `approved` and writes `proposal.approved`. It does not store an invoice
and it does not write a ledger ref.

Approving that proposal needs a Bigcapital API key. Save it with the secret
name `bigcapital-api-key` before you approve. The shell does not stop the
compose project when the window quits.

## Limits on the machine that recorded this note

The Docker daemon on that machine accepts the socket only from an elevated
account. The desktop account's `docker info` fails with permission denied, so
the shell reports that this account cannot use Docker and does not start the
compose project. The approval check used the Bigcapital `v0.25.52` server
already listening on `127.0.0.1:3000`. `docker compose config` accepted the
pinned file. That is not the same as the desktop process starting the stack.
