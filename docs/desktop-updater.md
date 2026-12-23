# Desktop updater

The desktop shell uses `tauri-plugin-updater` 2.14.1. Update artifacts must be
signed. That check cannot be turned off.

## What is configured

The stable feed is
`https://github.com/Workbox-Lab/owneryard/releases/latest/download/latest.json`.
The beta feed is
`https://github.com/Workbox-Lab/owneryard/releases/download/updater-beta/latest.json`.
Stable is the default. Beta is an opt-in on the Updates screen.

No production updater key is stored in this repository. The public key in the
app config is empty until a release key is chosen. With no key, or with no
feed, the shell installs nothing.

## Before an install

The shell checks on launch and every 24 hours. When an update is available it
shows "Update available → Restart to update".

In Local mode the shell asks the loopback backend `GET /api/idle`. A proposal
approval records a `proposal.commit` job while the commit runs. The update
waits while that job is active. If the backend does not answer, the update is
not installed.

After the backend is idle, Local mode copies `pglite/` and `documents/` into
`backups/pre-update-<time>/`. If that copy fails, the update is not installed.
There is no Restore button. Copy those folders back after quit. The backup
exclusions and restore steps are in [desktop.md](desktop.md). Database
migrations run when the local backend next opens.

## Tests

Signature tests create a disposable key in a temporary folder, sign a fixture,
and reject a changed fixture. Those keys are not committed.

A full install from version N to N+1 on macOS, Windows, and Linux needs signed
release artifacts and the production key. Those release checks are still open.
