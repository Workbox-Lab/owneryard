# Desktop demo GIF script

These recordings are not in the repository. Use the fictional shop Thandi
Signs only. Do not film a real slip, a real bank export, or a live set of
books. If a screen shows anything other than the invented figures, stop.

The web GIF script is [demo-gifs.md](demo-gifs.md). This page is the desktop
shell.

Suggested names, when the files exist:

1. `docs/demo-desktop-connect.gif`
2. `docs/demo-desktop-offline.gif`
3. `docs/demo-desktop-local.gif`

Do not record a signed-installer GIF. Current builds are unsigned.

## Before you record

- Start the shell from [desktop.md](desktop.md).
- For Connect, run a local web server whose `GET /api/health` returns product
  Owneryard. The default field is `http://127.0.0.1:3314`.
- Sign in as `thandi@example.com`. Set `WEB_OTP_FILE` outside the repo. This
  build writes the code to that file. Do not film an inbox.
- Crop out tokens, `.env`, passphrases, and OTP paths.
- Use isolated `TALLYHAND_DESKTOP_DATA` and `TALLYHAND_DESKTOP_CONFIG`
  folders so the recording does not open someone else's connection file.

## 1. Connect and open the server

About 20 seconds.

1. Show the first-launch picker: **Connect to a server**, the URL field,
   **Check server and sign in**, **Sign in with browser**, and
   **Use this computer (local)**.
2. Press **Check server and sign in**.
3. Hold on the server sign-in page inside the window.
4. After the server page opens, use **Connection → Servers** and show the
   picker again. Then use **Open** on the saved server.

## 2. Connect offline cache

About 15 seconds.

1. Open a server once so a screen can be cached.
2. Stop that server, or take the machine offline.
3. Relaunch. Hold on
   `offline. Approve and propose stay off until the server answers.`
4. Show that Approve and Propose stay disabled.
5. If no cache exists, do not fake one. Skip this GIF.

## 3. Local mode limits

About 20 seconds.

1. On a clean config, press **Use this computer (local)**.
2. Hold on the notice. On the machine that wrote the install guide, the
   AppImage started the bundled backend and Docker was denied for that
   account. Film the notice the running app actually shows.
3. In **Local books**, create a proposal, approve it, and hold on
   `locally approved` and the valid audit line. Do not show a ledger ref,
   and do not caption that approval as a stored invoice or a Bigcapital
   posting.
4. Scroll to **Local models**. If Ollama is missing or has no model, hold on
   that explanation. Do not film a model pull.
5. Do not caption this take as the full web books screens or a Docker
   Bigcapital ledger.
