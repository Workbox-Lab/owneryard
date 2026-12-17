# Launch checklist

For Francois. Nothing in `docs/launch/` has been posted, tweeted, or released.
Do not send the drafts until you have approved the exact text.

## Files in this repository

- [x] `PRODUCT_NAME` is Owneryard. Package scope stays `@tallyhand`. MIT licence
      and `NOTICE.md` are already in the tree.
- [x] README sections: tagline, how it works, docker quickstart, connect an
      agent, approvals, South African features, open-core table, Bigcapital
      notice, security, contributing, roadmap. Kenya is roadmap text only.
- [x] Docs pages: self-hosting, WhatsApp (with the plan's [S8] rates and
      citation), MCP, VAT201 limits, model providers, security and POPIA, FAQ
      ("this is not tax advice").
- [x] `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, issue templates
      (bug, feature, bank export profile).
- [x] `labels.json` includes `good first issue` and `help wanted`. The bank
      profile template requests those labels.
- [x] Fictional demo seed: `pnpm --filter @tallyhand/db db:seed`.
- [x] Shot list for the four GIFs: `docs/demo-gifs.md`.
- [x] Draft launch thread and three follow-ups in this folder.

## Still needs Francois

- [ ] Name clearance. Owneryard is the product name in the repo. Trademark
      registers were not searched. §16.1 of the build plan cleared the old
      name "Tallyhand" as a clash, not this name as a registration.
- [ ] GitHub description, set on the repository (not in a file the app reads):
      "Open-source AI bookkeeper for SA small businesses. An open alternative
      to QuickBooks/Xero, run by chat, WhatsApp or any MCP agent."
- [ ] GitHub topics: `bookkeeping`, `accounting`, `mcp`, `mcp-server`,
      `generative-ui`, `whatsapp`, `south-africa`, `vat`, `self-hosted`,
      `open-source`.
- [ ] Create the labels from `labels.json` on GitHub. The template cannot
      attach a label that does not exist yet.
- [ ] Record the four GIFs from `docs/demo-gifs.md` and add the files. The
      README does not embed a missing image.
- [ ] Approve the exact text in `thread.md`, `follow-up-whatsapp.md`,
      `follow-up-mcp.md`, and `follow-up-vat201.md`, then post them yourself.
- [ ] GitHub Pages. Do not enable it from a workflow in this repo. The
      `site/` template still has unfilled placeholders. Leave Pages off until
      a site is actually ready.
- [ ] Release `v0.1.0` with a changelog and an SBOM. Not created here.
- [ ] Desktop installers. Phase 3. Not this milestone.

No bought stars, no sockpuppets, and no third-party trademark in the product
name. The drafts do not quote a usage statistic.
