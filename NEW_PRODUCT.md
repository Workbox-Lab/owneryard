# New product checklist

Use this when spinning a product out of the Workbox Lab template. The
`scripts/new-product.sh` script does the local copy and fills the name, slug
and standard Workbox URLs. Everything below is still on you, and nothing
should be pushed or posted until Francois approves.

## 0. Name it carefully

- Choose a slug and a public name that you could defend as your own.
- Do **not** put another company's trademark in the project name, package
  name, binary name or domain (`OpenTheirProduct` invites a takedown).
- "Open-source alternative to {{INSPIRED_BY}}" belongs in the description,
  README and landing page — not in the title.

## 1. Create the local copy

From the `fastfollow/` folder:

```bash
./scripts/new-product.sh my-slug "My Product Name"
```

This writes `products/my-slug/` and fills `{{PRODUCT_NAME}}`,
`{{PRODUCT_SLUG}}`, `{{GITHUB_OWNER}}`, `{{REPO_URL}}`, `{{SITE_URL}}`,
`{{PRODUCTS_INDEX_URL}}`, `{{X_URL}}` and `{{YEAR}}`. It does not talk to
GitHub.

## 2. Fill the remaining placeholders

Search the new folder for `{{` and replace:

- `{{TAGLINE}}` — one short line for what it does
- `{{INSPIRED_BY}}` — the closed product, in plain language
- `{{INSTALL_COMMAND}}` — the real one-line install
- `{{DEMO_VIDEO_URL}}` — or leave blank and use the GIF only
- `docs/demo.gif` — a short, looping demo (also copy it to `site/demo.gif`)

Update the Features and Roadmap sections so they describe this v0, not the
template.

## 3. After the GitHub org exists (do not do this until approved)

When the `Workbox-Lab` org exists and Francois has asked you to publish:

1. Create a new public repository named `{{PRODUCT_SLUG}}` from this folder
   (or mark `template-repo` itself as a GitHub template and use "Use this
   template"). Do not put a remote on the shared template until that is
   agreed.
2. Set repository topics, for example: `open-source`, `self-hosted`, and
   honest topic words for the problem space. Do not use the other company's
   trademark as a topic if you can avoid it.
3. Create labels from `labels.json` (`good first issue` and `help wanted`
   must exist):

   ```bash
   # Requires GitHub CLI, run only after the repo exists and you have approval
   jq -c '.[]' labels.json | while read -r row; do
     name=$(echo "$row" | jq -r .name)
     color=$(echo "$row" | jq -r .color)
     desc=$(echo "$row" | jq -r .description)
     gh label create "$name" --color "$color" --description "$desc" --force
   done
   ```

4. Enable GitHub Pages via the `Deploy site` workflow (it publishes the
   `site/` folder). Confirm `{{SITE_URL}}` matches the actual Pages URL.
5. Add a first release when v0 is actually runnable (`git tag v0.1.0` and
   push the tag — only after approval). The Release workflow opens the
   GitHub Release from the tag.

## 4. Add the product to the tracker and the index

1. Add a row to the [Workbox Products Tracker](https://docs.google.com/spreadsheets/d/1FSB9CK6SK-AzU0_ZcODM1dzeRtGHmpTmQysvS51UUVM/edit).
   Status starts as `idea` or `building`. Fill Inspired by, Repo URL and
   Site URL as they become real.
2. Add an entry to `products-index/products.json` when you are ready to
   list it on the org page (usually at launch, Status `launched`).

## 5. Launch

Follow `../launch-kit/launch-day-runbook.md`. Draft the X thread, Show HN,
Reddit and Product Hunt text from the kits in `../launch-kit/`. **Every
post needs Francois's yes on the exact text before it goes out.**

## 6. After launch

- Reply to issues quickly.
- Keep `good first issue` labels current.
- Post a short changelog update when you actually ship something (draft,
  then get approval).
- Update Stars, Open issues and Last release in the tracker.
