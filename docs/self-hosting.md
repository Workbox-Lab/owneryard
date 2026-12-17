# Self-hosting

Owneryard runs from this repository. Bigcapital is a separate AGPL-3.0 program.
`docker/compose.bigcapital.yml` only pulls its published images. This repository
does not include or modify Bigcapital's code, and it does not build those
images from a checkout of that project.

## What you need

- Docker with Compose v2
- Node.js `>=26.14 <27` and pnpm 12.28.0 on the host, for `pnpm tallyhand setup`
- A machine that can spare several GB of disk for images

The core file is Postgres 18.7, Redis 8, the web app, the MCP service, and the
worker. The optional Bigcapital file adds the published server and web app at
tag `v0.25.52`, plus MariaDB, Redis, Gotenberg, Garage, ClickHouse, and an Envoy
proxy. Auto-update is left out so the `v0.25.52` pins stay. That stack is about
eight containers. ClickHouse, MariaDB, the server, and Gotenberg together want
more than a 2 GB VM. Give the host at least 4 GB of RAM before adding that
file, and more if you also start Ollama. This document does not claim a measured
resident set: boot the stack on your machine and watch `docker stats`.

Ollama is optional and pinned to `0.40.21`. It is not bundled in the app image.

## Configure

```bash
cp .env.example .env
cp docker/bigcapital.env.example docker/bigcapital.env
```

Replace `POSTGRES_PASSWORD`, `MASTER_KEY`, `BETTER_AUTH_SECRET`,
`INTERNAL_JWT_SECRET`, and `MCP_TOKEN` in `.env`. Generate the key with
`openssl rand -base64 32` and the auth secrets with `openssl rand -base64 48`.
`PRODUCT_NAME` stays `Owneryard`.

In `docker/bigcapital.env`, replace the database, JWT, ClickHouse, and Garage
placeholders. In `docker/bigcapital/garage.toml`, replace `rpc_secret` with 64
hex characters (32 bytes) and replace `admin_token`. `BIGCAPITAL_BASE_URL` in `.env` should be
`http://bigcapital-server:3000` when the web container and Bigcapital share the
compose network. From the host, the proxy listens on port 8080 unless you
change `PUBLIC_PROXY_PORT`.

Postgres 18 stores its data directory under the volume mounted at
`/var/lib/postgresql`. Do not mount that volume at `/var/lib/postgresql/data`.

## Start

From the repository root:

```bash
docker compose --env-file .env -f docker/compose.yml up -d
docker compose --env-file .env -f docker/compose.yml -f docker/compose.bigcapital.yml --env-file docker/bigcapital.env up -d
docker compose --env-file .env -f docker/compose.yml --profile whatsapp up -d
docker compose --env-file .env -f docker/compose.yml -f docker/compose.ollama.yml up -d
```

The second command needs both env files. Compose reads `--env-file` for
`${...}` substitution. Repeat the flag for each file, or export the variables
in the shell. Compose also looks for `docker/.env` and may warn that
`POSTGRES_PASSWORD` is unset. The value from `--env-file .env` is the one
applied. `docker compose --env-file .env -f docker/compose.yml config` shows
the password that Postgres receives. Write that same password into
`DATABASE_URL` in `.env`. `env_file` entries are not expanded.

The WhatsApp profile also needs `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`,
and `WHATSAPP_DISPLAY_NUMBER`. Nothing in these files calls Meta by itself.

The MCP service uses an in-memory ledger and sets `LEDGER_CURRENCY` to `ZAR`
unless `.env` sets another 3-letter code. The web app and the worker use
Postgres and Redis.

## First run

With Postgres reachable at `DATABASE_URL`:

```bash
pnpm install
pnpm tallyhand setup
```

The command runs migrations, creates the owner, asks for the Bigcapital URL and
API key, and checks `GET /api/organization/current`. It then seeds tax rates
and accounts from the South Africa country pack. If the organisation currency
is not ZAR, it stops before those ledger writes and tells you. The API key is
sealed with `MASTER_KEY` and stored in the database. The prompts can be skipped
by setting `SETUP_OWNER_EMAIL`, `SETUP_OWNER_NAME`, `SETUP_BUSINESS_NAME`,
`BIGCAPITAL_BASE_URL`, and `BIGCAPITAL_API_KEY`.

## Backups

`docker/backup.sh ./backups` writes a `pg_dump` of the Owneryard database, a
tar of the `documents` volume, and, when `bigcapital-mysql` is running, a
MySQL dump. Restore one file with `docker/restore.sh postgres|documents|bigcapital FILE`.

A host cron entry is enough for a nightly run. For example, at 02:15 in the
server's local time:

```cron
15 2 * * * cd /opt/owneryard && docker/backup.sh /var/backups/owneryard
```

Keep the backup directory on another disk. These scripts do not upload
anywhere.

## Fictional demo business

After migrations, this inserts an invented signage shop, a staff member, and
an accountant. It does not insert customers, invoices, slips, or bank lines.
The tax number `DEMO-NOT-A-VAT-NUMBER` is not a registration.

```bash
pnpm --filter @tallyhand/db build
pnpm --filter @tallyhand/db db:seed
```

Running it again keeps the same business. The web shell still signs in with an
email code and, in this release, keeps its own in-memory books. The seed is
the database row for demos. It is not a copy of anyone's books.
