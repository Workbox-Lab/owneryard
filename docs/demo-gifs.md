# Demo GIF script

Four short recordings. Every name and amount below is invented. Do not
photograph a real slip, open a real bank export, or read figures off a live
set of books. If a screen shows anything other than these figures, stop and
reset.

The files are not in the repository yet. When they exist, keep each one short
and looping. Suggested names:

1. `docs/demo-invoice.gif`
2. `docs/demo-whatsapp.gif`
3. `docs/demo-month.gif`
4. `docs/demo-vat201.gif`

## Before you record

- Business on camera: Thandi Signs. Email `thandi@example.com`. Tax number,
  if it appears, `DEMO-NOT-A-VAT-NUMBER`.
- The database seed is `pnpm --filter @tallyhand/db db:seed`. The web shell in
  this release does not read those rows. It keeps in-memory books and creates
  the sign-in user when the email code is accepted.
- Set `WEB_OTP_FILE` to a path outside the repo. This build writes the sign-in
  code to that file. It does not send mail. Read the code from the file, type
  it, and do not film an inbox.
- For the invoice GIF only, set `WEB_SCRIPTED_INVOICE=1`. That flag ignores the
  wording and proposes one invoice to the in-memory customer `Acme (Pty) Ltd`:
  10 × R850 consulting, due 30 days, plus VAT from the South Africa pack. Turn
  the flag off before the other GIFs. With the flag on, every prompt becomes
  that invoice.
- Crop out tokens, `.env`, and the OTP file path.

## 1. Invoice, then approve

About 20 seconds.

1. Open the web app and sign in as `thandi@example.com`.
2. On the home prompt, type: `invoice Acme for 10 hours at R850, due in 30 days`.
3. Wait for the proposal card. The total is computed by the app. The model
   script does not type the total.
4. Open the card if the amount is off the first screen, then tap Approve.
5. End on the approved state. Do not cut in a second business.

## 2. WhatsApp slip, then approve

The card text is the fixture in `packages/wa-cards`: a Builders Depot slip
dated 3 Dec 2026, total R650,00 including VAT, VAT R84,78 at the standard
rate, category repairs and maintenance, paid from an invented current account.
Buttons: Approve, Edit, Reject.

Do not use a fuel slip. Petrol and diesel are zero-rated in the guide this
project read, so a fuel photo is the wrong demo.

This repository does not call Meta until a WhatsApp Business account is
configured, and the template definitions are not submitted. Record this GIF
only on a number you control, with a slip you drew or typed for Builders
Depot. Send the photo, wait for the card, tap Approve. If Meta is not
connected, do not fake a phone screenshot. Leave this file out until the
webhook can return that card.

## 3. How the month went

The home prompt does not have a scripted dashboard. `WEB_SCRIPTED_INVOICE=1`
must be off, or the prompt will propose the Acme invoice again.

What you can record in this build:

1. Approve the invoice in GIF 1 first, in the same running web process, so
   the in-memory books contain that one invented invoice.
2. Open Reports.
3. Leave the dates on March 2026 and press "Load profit and loss".
4. Show the table. The only activity is the Acme invoice. Say that in the
   caption. Do not type a comparison figure that the table does not show.

A chat reply to "how did we do this month vs last?" needs a saved chat model
that emits the report screen. That is a later take, with the same fictional
shop, after someone has reviewed the model's output. Do not publish a take
where the model invents a month.

## 4. VAT201 draft with a blocker

`WEB_SCRIPTED_INVOICE` off. Sign in. Open VAT201.

Leave the form defaults: period 1–31 March 2026, invoice date 10 March 2026,
gross `600000` cents (R6 000), evidence `full`, supplier VAT number empty.
Pick an input tax code. Press "Draft VAT201".

The draft should show a blocker that input tax above R5 000 needs the
supplier VAT number. Hold on that blocker. The page does not file. Do not add
a caption that says the return was submitted.
