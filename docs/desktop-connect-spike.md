# Desktop Connect: remote URL or bundled UI

M24 follows option 1 from the plan (§10.3): the Tauri window navigates to the
server URL. The bundled Vite app is only the first-launch picker, the saved
server list, and the offline read-only cache.

## Why the remote page

The person gets the server's own screens, including sign-in, so the desktop
app and the web app cannot drift apart. There is no second copy of
`packages/web-ui` inside the desktop bundle, and the server does not need
CORS headers for those screens because they are same-origin once the window
has navigated.

A bundled UI that called the remote API (option 2) would need a CORS or HTTP
allowlist, and an old desktop build could disagree with a newer server. That
cost is not worth it for Connect mode. Local mode, which does ship a UI next
to a loopback API, is a later milestone.

## What is restricted

`src-tauri/capabilities/shell.json` grants health, profile, and navigation
commands to the local shell only. It has no `remote` urls.

After `GET /api/health` succeeds, the shell adds one runtime capability whose
pattern is that origin plus `/*`, with `local: false`, and whose only
permission is `allow-cache-snapshot`. A different host, port, or scheme does
not match. The command also checks the webview URL and returns `origin denied`
without writing the cache.

Tauri's runtime ACL is additive: switching servers does not delete the
previous grant. The command's origin check still refuses any page that is not
the active server.

On Linux, Tauri cannot tell an iframe request from the top-level page. Connect
mode does not embed the server in an iframe; it navigates the window. The
snapshot command only stores truncated screen text.

## What this milestone does not do

Local mode starts a loopback sidecar for this computer's books. Secrets
are not written into the config file. Updater and signing notes are in
[desktop-updater.md](desktop-updater.md) and
[desktop-signing.md](desktop-signing.md). Install steps are in
[desktop.md](desktop.md). macOS and Windows were not built on this machine.
On Linux, WebKitGTK's `Intl` can group currency differently from the Chromium
page for the same country-pack formatter. The formatter function is unchanged.
