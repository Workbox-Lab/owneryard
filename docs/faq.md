# FAQ

## Is this tax advice?

No. Owneryard drafts a VAT201 and an EMP201 so a person can review them. It
does not tell you what you owe, whether you must register for VAT, or how to
treat a supply. It does not file with SARS. Ask a registered tax practitioner
or SARS before you file.

The EMP201 draft uses payroll totals you type. It does not calculate PAYE,
UIF, or SDL.

The VAT201 draft is invoice basis only. It leaves out accommodation fields
except as a warning, and it blocks input tax when the tax invoice is not good
enough. The limits and the guide we read are in [vat201.md](vat201.md).

## Is the demo business real?

No. `pnpm --filter @tallyhand/db db:seed` inserts Thandi Signs, three
`example.com` addresses, and the tax number `DEMO-NOT-A-VAT-NUMBER`. There are
no customers, invoices, or bank lines in that seed. Do not replace it with a
real shop's names or numbers for a public recording.

## Does approving a card change the books?

Yes, when the channel and the role are allowed to approve, and the preview
hash still matches. Until then the change is a proposal. The accountant role
does not get an approve button. The standalone MCP process uses an in-memory
ledger and is not the Bigcapital books. See [mcp.md](mcp.md).

## Can I use my own model?

Yes. Chat, vision, and transcription each have a route. Ollama is the local
option. See [models.md](models.md).

## Does WhatsApp cost money?

Meta charges the WhatsApp Business account you connect. The rates recorded for
this project, and the page they came from, are in [whatsapp.md](whatsapp.md).
User messages to the business are free on that card. This repository does not
bill you.

## Where is Kenya?

On the roadmap, as a future country pack. It is not implemented. Kenyan tax,
eTIMS, and M-Pesa details have to be checked before that work starts.

## Where do I report a security problem?

team@workboxlab.com. Details are in [SECURITY.md](../SECURITY.md). Please do
not file a public issue that includes a secret.
