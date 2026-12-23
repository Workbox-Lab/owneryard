# Desktop signing

Signing is local. This repository does not add a GitHub Actions workflow for
it, and it does not buy certificates.

## Modes

`TALLYHAND_SIGNING_MODE=test` is the default. It writes `SHA256SUMS` next to
the installers and sidecar binaries and signs nothing. These artifacts are for
local testing.

`TALLYHAND_SIGNING_MODE=production` refuses to continue when a prerequisite is
missing. A dry run still fails closed. It does not create a signing key.

```bash
pnpm --filter @tallyhand/desktop sign -- --mode test --platform linux --artifacts src-tauri/target/release/bundle/appimage
pnpm --filter @tallyhand/desktop sign -- --mode production --platform linux --dry-run
```

## Production prerequisites

macOS must run on macOS. It needs `APPLE_SIGNING_IDENTITY` or
`APPLE_CERTIFICATE`, plus notarisation credentials (`APPLE_API_KEY`,
`APPLE_API_ISSUER`, and `APPLE_API_KEY_PATH`, or `APPLE_ID`,
`APPLE_PASSWORD`, and `APPLE_TEAM_ID`). Bundled sidecars are signed with the
hardened runtime before the installer, then the plan notarises, staples, and
checks `spctl` and `codesign --verify`.

Windows needs `WINDOWS_CERTIFICATE` and `WINDOWS_CERTIFICATE_PASSWORD`, or
`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_CLIENT_SECRET`. The Azure
path uses `artifact-signing-cli`.

Linux needs `TALLYHAND_CHECKSUM_KEY`, a GPG key id that already exists. The
script signs `SHA256SUMS`. It does not generate that key.

## Approvals still required

Apple Developer Program membership and a Developer ID Application certificate
need approval and spend. Windows OV, EV, or Azure Artifact Signing needs the
same. The Linux checksum key needs a chosen custodian. Until those exist,
use the unsigned test mode. Production signing is not available on this
repository's current configuration.
