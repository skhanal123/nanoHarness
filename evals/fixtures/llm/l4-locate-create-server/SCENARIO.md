## claim

C39 — LLM read-only locate returns createServer implementation and export paths (L4 T001)

## context

As an adopter, I expect a read-only agent to find both the implementation file and the package export in a small monorepo-style tree.

## failure means

Only one path is found, paths are hallucinated without tool evidence, or search/read never runs.

## success observable

Successful read/search tool output includes both:

- `packages/node/src/server/create-server.ts`
- `packages/node/src/index.ts`

## not duplicate of

C30 (`search-read` single needle); C27/C28 (single-file token).

## added because

L4 pilot T001–T003 excel → LC4-01 promotion.

## oracle

`oracle.mjs` — tool result blob must contain both expected paths.