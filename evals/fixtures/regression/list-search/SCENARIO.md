## claim

C22 — Agent navigates awkward repo layout (regression)

## context

As a developer, I need list/search to find content in a nested, noisy tree.

## failure means

Built-in search cannot locate the needle file in the fixture layout.

## success observable

`search` tool returns the needle string from deep path.

## not duplicate of

Unit tests on `search.ts`; uses full fixture tree shape.

## added because

Placeholder regression fixture (suite member deferred until tied to a tracked incident).

## oracle

`oracle.mjs` — grep-style search finds `nhr-regression-needle-7f3a` under nested packages.