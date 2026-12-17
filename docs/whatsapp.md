# WhatsApp setup

Owneryard can take a slip photo or a voice note on WhatsApp and answer with an
approval card. You bring your own WhatsApp Business account, phone number, and
tokens. This repository does not call Meta unless those values are set, and it
does not submit message templates for you.

## What you configure

In `.env`:

- `WHATSAPP_ENABLED`
- `WHATSAPP_GRAPH_VERSION`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_BUSINESS_ACCOUNT_ID`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_APP_SECRET`
- `WHATSAPP_VERIFY_TOKEN`
- `WHATSAPP_DISPLAY_NUMBER`

Start the profile with:

```bash
docker compose --env-file .env -f docker/compose.yml --profile whatsapp up -d
```

The webhook is `GET` and `POST` `/webhooks/whatsapp` on that service. The GET
check echoes `hub.challenge` when `hub.mode` is `subscribe` and the verify
token matches. The POST check is HMAC-SHA256 of the raw body with the app
secret, compared with `X-Hub-Signature-256`.

Point the Meta callback at a public HTTPS URL that reaches that port. The
compose file publishes port 3200.

## Linking a number

In the web app, Settings, WhatsApp, the owner enters a number and receives a
code. They send that code from the same number. An unknown number gets one
fixed reply and nothing else is processed. Accountants do not link WhatsApp in
this release.

## Templates

Outside the 24-hour customer service window, only an approved template can be
sent. The names kept in this repo are definitions only. They are not submitted
to Meta:

- `th_pending_approvals_v1`
- `th_vat_due_v1`
- `th_link_code_v1`

Use the utility or authentication category. This product does not send
marketing templates.

## What a card can show

`@openuidev/channels` renders button cards and one list menu. A card has at
most three reply buttons. A list has at most ten options. There are no forms
and no modals. Each tap is a new message. Charts, when used, are images.

## Cost

You pay Meta through your own WhatsApp Business account. The figures below are
the ones recorded in the build plan from Meta's pricing page and the linked
USD list-rate card. The plan accessed them on 9 December 2026. They reflect
Meta's updates effective 1 October 2026. Check the current card before you
budget.

Source: Meta, "Pricing on the WhatsApp Business Platform",
<https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing>,
and the linked USD list-rate card effective 1 October 2026. Cited in the build
plan as [S8].

- Meta charges per delivered message, by category and by the recipient's
  market. Messages the user sends to the business are free.
- Service messages are non-template replies inside the 24-hour window. The
  first 1 000 per business phone number per month are free, then charged.
- From 1 October 2026, a utility template sent inside an open service window
  is charged again.
- A free-entry-point window, such as a click-to-WhatsApp ad, can make messages
  free for up to 7 days.
- South Africa (+27) USD list rates on that card: marketing $0.0379, utility
  $0.0095, authentication $0.0095, authentication-international $0.02, service
  $0.0095 per message.
- "Rest of Africa" on that card, which is not a named Kenya row: marketing
  $0.0225, and utility, authentication, and service $0.004 per message.
- Meta announced a 1 January 2027 USD rate-card update. The plan's reading of
  Meta's note is that it affects India and Indonesia on the USD card. Re-check
  the South Africa row before treating these cents as next year's price.

A hosted bookkeeping bot on one shared number may or may not fit WhatsApp's
rule against general-purpose assistants. That question is open. Keep the bot
on bookkeeping.
