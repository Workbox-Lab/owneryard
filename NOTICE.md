# Notice

Owneryard is licensed under the MIT License. See [LICENSE](LICENSE).

Bigcapital is a separate program, licensed under AGPL-3.0. It is not included in
this repository, and its code is not modified here. Owneryard talks to
Bigcapital only over HTTP, as an unmodified service. Do not copy Bigcapital
source, forks, or excerpts into this repository.

Beancount is a separate program, licensed under GPL-2.0. It is not included in
this repository, it is not a dependency, and this repository does not run it.
`packages/ledger-beancount` only writes and reads plain text files. Do not copy
Beancount source into this repository.

The MCP TypeScript SDK (`@modelcontextprotocol/server`,
`@modelcontextprotocol/client`, and `@modelcontextprotocol/hono`) is Apache-2.0.
It is a dependency. Its source is not copied into this repository.

PapaParse (`papaparse`) and `ofx-data-extractor` are MIT. They are dependencies.
Their source is not copied into this repository.

The Vercel AI SDK (`ai`, `@ai-sdk/openai-compatible`, and `@ai-sdk/anthropic`)
is Apache-2.0. It is a dependency. Its source is not copied into this
repository.

OpenUI Lang (`@openuidev/lang-core` and `@openuidev/react-lang`) is MIT. It is a
dependency. Its source is not copied into this repository. The paid Thesys
Gateway and Autofix are not used.

Recharts is MIT. It is a dependency. Its source is not copied into this
repository.

better-auth is MIT. It is a dependency. Its source is not copied into this
repository.

The Bigcapital HTTP adapter is generated from the OpenAPI schema at tag
`v0.25.52` (`shared/sdk-ts/openapi.json`, 355 paths). That file is a schema, not
Bigcapital source. The published images are pulled unmodified and pinned; the
tag is never `latest`.
