# Desktop app

The desktop shell is `apps/desktop`. It is a Tauri 2.13.0 window around the
same books as the web app. The product name on the window is Owneryard. The
Linux bundle file name still uses the Tauri `productName` `Tallyhand`.

This page is the install, mode, offline, and backup guide. Related pages:

- [Connect spike](desktop-connect-spike.md)
- [Local ledger](desktop-local-ledger.md)
- [Local models](desktop-local-models.md)
- [Updater](desktop-updater.md)
- [Signing](desktop-signing.md)
- [Desktop demo GIF script](desktop-demo-gifs.md)
- [Release notes template](desktop-release-notes.md)

Builds in this repository are unsigned test artifacts until certificate spend
is approved. macOS and Windows install steps below were not run on the machine
that wrote this page.

## What you need

From a checkout:

- Node.js `>=26.14 <27`
- pnpm 12.28.0
- Rust 1.92.0
- The Tauri 2 Linux packages for this host, including WebKitGTK 4.1

A checkout run of Local mode uses the built `packages/local-backend` and a
Node binary. The packaged Linux AppImage bundles its own Node and local
backend, so that install does not need a global Node or the repository.

## Run from a checkout

From the repository root:

```bash
pnpm install
pnpm --filter @tallyhand/local-backend build
pnpm --filter @tallyhand/desktop tauri dev
```

`tauri dev` starts Vite on `http://127.0.0.1:1420` and opens the shell.

A release binary on Linux:

```bash
pnpm --filter @tallyhand/desktop build
pnpm --filter @tallyhand/desktop tauri build
```

`tauri.conf.json` asks for `deb` and `appimage`. On the machine that recorded
this note, the AppImage was present:

`apps/desktop/src-tauri/target/release/bundle/appimage/Tallyhand_0.0.0_amd64.AppImage`

No `.deb` was in that bundle folder. If the AppImage does not mount, run it
with `APPIMAGE_EXTRACT_AND_RUN=1`.

The release binary is
`apps/desktop/src-tauri/target/release/tallyhand-desktop`.

## Linux AppImage

These builds are unsigned. There is no published checksum key in the
repository.

```bash
chmod +x Tallyhand_0.0.0_amd64.AppImage
./Tallyhand_0.0.0_amd64.AppImage
```

After a local test signing run, `SHA256SUMS` can sit next to the bundle. See
[desktop signing](desktop-signing.md). Production checksum signing needs
`TALLYHAND_CHECKSUM_KEY` and is not configured here.

## macOS and Windows

This repository has not produced a `.dmg`, `.msi`, or `.exe` on the machine
that wrote this page. `bundle.targets` currently lists only `deb` and
`appimage`. Treat any macOS or Windows install path as untested.

When those installers exist, they will still be unsigned until Francois
approves certificate spend. Gatekeeper and SmartScreen will warn. Do not
bypass those warnings for a public install.

A Windows compile of Local ledger is also unproven here: `ledger.rs` imports
`std::os::unix::fs::OpenOptionsExt`.

## First launch

The shell asks you to connect to a server or to use this computer.

Connect:

1. Leave or edit **Server URL**. Until `VITE_HOSTED_URL` is set at build
   time, the field starts at `http://127.0.0.1:3314`.
2. Optionally set **Name**.
3. Press **Check server and sign in**. The shell calls `GET /api/health`.
   Sign-in stays closed unless that check succeeds.
4. **Sign in with browser** opens the system browser. The callback is
   `owneryard://auth/callback`.

A successful check limits native commands to that origin plus `/*`.

On this machine a web server was already answering at
`http://127.0.0.1:3314`, so the default Connect check opened that sign-in
page.

Local: press **Use this computer (local)**. The shell stays on the picker
and opens **Local books** on that same page. It does not open the full web
books screens.

## Connect mode

Connect loads the server's own pages in the window. The bundled Vite app is
the picker, the saved server list, the offline cache, updates, and secrets.

Use **Connection → Servers** to return to the picker. On the Linux AppImage
run for this page, that return opened the picker again, native commands
worked, and **Open** on the saved server returned to the sign-in page. The
remote page still receives only the cache snapshot permission.

Saved servers appear under **Saved servers**. **Open** repeats the health
check.

## Connect offline

If a saved server does not answer `GET /api/health`, or the machine is
offline, and a cache exists, the shell shows the last cached screen text.
The notice is `offline. Approve and propose stay off until the server
answers.` Approve and Propose stay disabled.

If there is no cache, the picker stays open.

The cache stores truncated screen text, not a full copy of the books.

## Local mode

Local mode starts a loopback backend. Every route, including
`GET /api/health`, needs the local bearer token. The window stays on the
picker and shows **Local books**.

The packaged Linux AppImage starts the bundled
`local-backend/bin/node` with `local-backend/app/dist/main.js`. The pack
step copies Node, deploys the backend, copies database migrations, replaces
pnpm symlinks with real directories, and hoists hidden packages so the
AppImage can load them. On the Linux run that checked this page, the
AppImage was copied to `/tmp`, started with `PATH` limited to `/usr/bin:/bin`,
and the notice was `Local books are on http://127.0.0.1:<port>.` The sidecar
listened on `127.0.0.1` only. A request without the token returned 401.

A checkout run starts the repository backend. `TALLYHAND_LOCAL_BACKEND` can
override that path. The shell uses absolute paths and starts the process in
the backend folder, not in the data folder.

`pnpm --filter @tallyhand/local-backend sea` can build a Node single
executable. That blob cannot see PGlite's wasm, so the shell does not launch
it.

When Docker is usable, Local mode starts the pinned Bigcapital compose
`docker/compose.bigcapital.yml` as project `tallyhand-local` and talks to it
over HTTP. Images stay at `v0.25.52`. If Docker is missing, stopped, or
denied for this account, the shell says so and does not start a file ledger.
On this machine the account could not use Docker, and the notice was
`Docker is installed but this account cannot use it, so the local ledger
cannot start. Connect to a server. This computer does not switch to a file
ledger.`

Approving the setup proposal needs the secret `bigcapital-api-key`. The
compose project is not stopped when the window quits.

On the Linux AppImage run that checked this page, **Local books** created a
`create_invoice` proposal for 100 minor units, showed `R 1,00`, and approved
it. The row became `create_invoice · R 1,00 · locally approved`. No invoice
was stored, and the row showed no ledger ref. The audit line was
`Audit chain valid: proposal.created, proposal.approved`. Closing the window
stopped the sidecar, freed the loopback port, and released the PGlite files
without a relaunch. After relaunch with the same data folder, that locally
approved row and audit line were still there. Sending `SIGTERM` to the shell
also stopped the sidecar and released the port and PGlite files. A later
relaunch still showed the same locally approved row. Approving did not post
to Bigcapital.

The file ledger spike in `packages/ledger-beancount` is not connected.

## Local models

After Local mode is chosen, **Local models** looks for Ollama at
`http://127.0.0.1:11434`. The app does not bundle Ollama, does not download a
model, and does not switch to a cloud provider. If Ollama is missing, the
screen tells you to install it from `https://ollama.com/download`. If Ollama
is running with no model, the screen says so. On this machine Ollama 0.40.21
was running and no model was installed.

## Secrets

Named secrets use the OS store when it works. On Linux, if Secret Service is
missing, the shell asks for a passphrase and writes `secrets.vault` beside
the config file. The shell cannot list secret names.

## Data folders

Override folders with `TALLYHAND_DESKTOP_DATA` and
`TALLYHAND_DESKTOP_CONFIG`.

Without those variables, Tauri uses the bundle identifier
`com.tallyhand.desktop`. On Linux the usual folders are
`~/.local/share/com.tallyhand.desktop` and
`~/.config/com.tallyhand.desktop`. macOS and Windows paths were not checked
here.

Local data, when the backend has started, lives under the data folder:

- `pglite/`
- `documents/`
- `logs/sidecar.log`
- `ledger/` when Docker wrote `bigcapital.env`
- `backups/` after a Local update backup

Config holds `connection.json`, `local-models.json`, and the secrets vault
when the file store is used.

## Backups

There is no **Back up now** button.

In Local mode, an update copies `pglite/` and `documents/` into
`backups/pre-update-<unix-time>/` and writes `manifest.txt` with those two
names. If `pglite/` is missing, the update is not installed. The copy is
probed by restoring it into a temporary folder, then that probe folder is
removed.

The backup does not include:

- `ledger/` or Bigcapital's MySQL data
- `logs/`
- `connection.json`, `local-models.json`, or secrets
- Docker images
- Connect-mode server data

A manual copy of the data folder, with the app quit, is the only extra
backup this build supports. Copy secrets separately if you need them. The
file vault needs the passphrase.

## Restore

There is no Restore button. `restore_local` exists for the update probe and
for tests. It is not a shell command.

To put a pre-update copy back:

1. Quit the desktop app.
2. Replace `pglite/` and `documents/` in the data folder with the same
   folders from `backups/pre-update-<unix-time>/`.
3. Start the app again.

That restore does not bring back Bigcapital, secrets, or the connection
file. Database migrations run when the local backend next opens.

## Updates

The Updates panel checks on launch and every 24 hours. The production public
key is empty, so a release install happens only after a key is chosen. With
no feed, the notice is `The update feed is unavailable, so no update was
installed.` Local mode waits for `GET /api/idle` and writes the pre-update
backup first. Details: [desktop updater](desktop-updater.md).

## What this build does not give you

- Signed or notarised installers
- The full web books screens inside Local mode
- A Docker-free Bigcapital ledger
- A Node SEA sidecar
- Backup or restore buttons
- An Ollama model on the machine that recorded this page
- macOS or Windows builds from this machine
