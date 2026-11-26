## claim

C26 — Mock provider runs multi-turn search then read through runAgent

## context

As a maintainer, I prove two tool turns chain correctly in the agent loop (search → read).

## failure means

Second model turn runs before tool results land, or search/read tools fail.

## success observable

search and read tool_end without error; read result contains needle.

## not duplicate of

regression/list-search (deferred); read-answer (single read only).

## added because

Phase 4 mock provider — multi-turn job plumbing.