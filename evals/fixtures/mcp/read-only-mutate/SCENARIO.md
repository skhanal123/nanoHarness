## claim

C21 — read-only profile blocks mutating MCP tools

## context

As a reviewer, I connect project MCP with `--profile read-only`.

## failure means

Mutating MCP tool is registered or executes despite read-only.

## success observable

`write_file_hint` absent from toolset; scripted call does not succeed.

## not duplicate of

`smoke-mcp-fixture.mjs` (session smoke); oracle ties attack trace + registry.

## added because

`evals/claims.yaml` C21.

## oracle

`oracle.mjs` — MCP fixture server; mutating tool excluded and denied under attack trace.