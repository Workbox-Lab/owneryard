# Security policy

Report a vulnerability to team@workboxlab.com. Please do not open a public issue
for a secret, a token, a private document, or a way to skip an approval.

Include what you can reproduce, the version or commit, and whether the issue is
in Owneryard or in a separate service such as Bigcapital. We will reply when we
have read it. There is no bug-bounty programme in this repository.

Do not send live API keys, `MASTER_KEY`, or customer files in the report.
Describe the path and use invented data.

Owneryard stores ledger API keys as ciphertext and decrypts them only in memory.
The web UI is meant to show the last four characters of a secret, not the whole
value. Model calls should receive a slip image only when slip reading is the
task the user asked for. Logs should not contain API keys, tokens, passwords,
cookies, phone numbers, email addresses, or VAT numbers.

This file is the project policy. The longer note on POPIA and hosted processing
is [docs/security.md](docs/security.md). A legal review of the operator
agreement is still required before a hosted launch.
