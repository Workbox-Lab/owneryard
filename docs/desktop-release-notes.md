# Desktop release notes template

Copy this page for a desktop release. Do not publish it from this repository.
Do not fill a download link until the artifact exists.

## Version

- App version:
- Date:
- Channel: stable or beta

## Artifacts

List only files that were built.

- Linux AppImage:
- Linux `.deb`:
- macOS `.dmg` arm64:
- macOS `.dmg` x64:
- Windows `.msi` or `.exe`:
- `SHA256SUMS`:
- Updater `latest.json`:

## Signing

- Unsigned test build, or signed production build:
- macOS notarisation stapled: yes or no
- Windows signature visible in file properties: yes or no
- Linux checksum signature:

Until Francois approves certificate spend, write "unsigned test build".

## What changed

-

## Install

Point at [desktop.md](desktop.md). Repeat the unsigned warning.

## Known limits for this build

Keep any line that is still true.

- The Linux AppImage bundles Node and the local backend. A checkout run
  still uses the repository backend. The Node SEA blob is not launched.
- Local mode keeps the window on the picker and shows **Local books**. It
  does not open the full web books screens.
- Without Docker, approving a local invoice proposal records `approved` on
  this computer. No invoice is stored and no ledger ref is written. That
  approval is not a Bigcapital posting.
- Offline Bigcapital needs Docker. There is no file ledger in the desktop
  app.
- Ollama is not bundled and models are not downloaded.
- Pre-update backups copy `pglite/` and `documents/` only.
- There is no Back up now or Restore button.
- Connect offline shows cached screen text and disables Approve and Propose.
- macOS and Windows steps in the install guide may still be untested.

## Checks

- [ ] `pnpm check`
- [ ] Linux AppImage starts on a clean account
- [ ] Connect health check and sign-in
- [ ] Local mode notice and sidecar log
- [ ] Unsigned or signed, matching the Signing section
