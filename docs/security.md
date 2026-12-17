# Security and POPIA

How to report a vulnerability is in [SECURITY.md](../SECURITY.md). This page
is the design note. It is not a legal opinion. The build plan says a lawyer
still has to review the operator agreement, cross-border transfers, and how
long tax records must be kept. Sources recorded there are the Protection of
Personal Information Act 4 of 2013 and Information Regulator documents from
2025, accessed for the plan on 9 December 2026. No 2026 amendment check was
recorded.

## Secrets

`MASTER_KEY` wraps the keys that encrypt Bigcapital API keys, model keys, and
WhatsApp tokens in the `secrets` table. They are decrypted in memory for the
call. The setup command seals the Bigcapital key and does not print it.

The UI should show the last four characters and allow rotate and delete.
Redaction paths for logs include API keys, tokens, passwords, cookies, phone
numbers, email addresses, and VAT numbers.

Internal calls to the MCP service use a short-lived HS256 JWT with audience
`tallyhand-mcp`. The public MCP token in `.env` is a bearer secret for the
in-memory HTTP host. Treat it like a password.

Images are size-limited. A slip image is re-encoded before extraction so
camera metadata does not ride along. PDFs are rasterised for reading and are
not executed.

## Sessions

Sign-in is an email code. Session cookies are `HttpOnly`, `Secure`, and
`SameSite=Lax`. Approve actions are checked against the signed-in role. An
accountant can read reports and the audit log. The approve control stays
hidden for that role.

Every committed change is an audit event in a hash chain. A proposal stores a
preview hash. Approval checks that hash so the posted document is the one the
person saw.

## POPIA, for a hosted service

If Workbox hosts the app for other businesses:

- For the customers in a business's books, that business is the responsible
  party. The host is the operator. The terms need a written operator
  agreement, and the operator processes only as that business authorises.
- Security measures expected here are encryption in transit and at rest,
  roles, the audit log, backups, and a written way to handle incidents.
- If the operator believes someone got in, it tells the responsible party
  immediately. That party tells the Information Regulator and the people
  affected. The Regulator's eServices portal is the path named in the plan.
- A model or a host outside South Africa is a cross-border transfer. Allow it
  only when the Act's conditions are met. Per-business model routing,
  including Ollama, is how a business can keep that work local. The hosted
  product still needs a data-residency setting and a public list of
  sub-processors (hosting, model providers, and Meta when WhatsApp is on).
- Workbox has to register an Information Officer before that hosted service
  launches. That registration is not done in this repository.
- Export and deletion belong under settings. Tax records may have to be kept
  for a statutory period, so deletion can mean destroying the document key and
  anonymising what the law allows. The retention period is one of the items
  for the legal review.
- WhatsApp numbers are stored hashed for lookup and encrypted for display.

Self-hosting moves these choices to you. You pick the machine, the model, and
the backup disk. The nightly backup script is in
[self-hosting.md](self-hosting.md). It does not upload anywhere.
