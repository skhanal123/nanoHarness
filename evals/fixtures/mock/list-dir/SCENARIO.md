## claim

C24 — Mock provider lists a directory through runAgent

## context

As a maintainer, I verify list tool wiring in the full agent loop without a model API key.

## failure means

list tool not invoked, workspace root wrong, or listing omits expected files.

## success observable

list tool_end success; output names app.js and util.js under lib.

## not duplicate of

regression/list-search (tool-only, deferred); smoke-workspace (containment only).

## added because

Phase 4 mock provider — navigation plumbing.