# Contributing to Owneryard

Thank you for helping. This project is maintained by
[Workbox Lab](https://github.com/Workbox-Lab). We want the path from "I noticed
something" to a merged change to be short and clear.

## Ground rules

- Be kind. We follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Keep changes focused. One problem per pull request.
- Do not invent usage numbers, star counts or testimonials in docs or marketing
  text.
- Do not use another company's trademark as a project, package or binary name.

## Find something to do

1. Search [open issues](https://github.com/Workbox-Lab/owneryard/issues) before
   filing a new one.
2. Look for labels `good first issue` and `help wanted`. A bank CSV or OFX
   profile, with a fixture that contains no real account data, is the kind of
   change those labels are for. Use the "Bank export profile" issue template.
   The label definitions are in `labels.json`. They have to exist on GitHub
   before the template can apply them.
3. Comment on the issue if you want to work on it, so nobody duplicates the
   effort.

## Report a bug

Use the Bug report template and include:

- What you expected
- What happened
- Steps to reproduce
- Version and environment

## Propose a feature

Use the Feature request template. Describe the job you are trying to get done,
not only the implementation you have in mind. v0 stays narrow on purpose; we may
defer ideas that do not serve the headline use case yet.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change. Add or update docs when behaviour changes.
3. Run `pnpm check` and confirm it passes.
4. Open a pull request with the template filled in.

Maintainers will try to reply to issues and review pull requests quickly — often
within a day or two of launch week, and reasonably fast after that.

## Local development

Requirements: Node.js >=26.14 <27 and pnpm 12.28.0.

```bash
pnpm install
pnpm check
```

`pnpm check` runs lint, typecheck, unit tests, and build. On pnpm 12, `pnpm ci`
is a clean frozen install, not the check suite.

## Licence

By contributing, you agree that your work is licensed under the MIT Licence in
[LICENSE](LICENSE).
