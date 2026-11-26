## claim

C23 — Mock provider completes read-then-answer through runAgent

## context

As a maintainer, I run eval without an API key to prove the agent loop executes read tools and finishes.

## failure means

Scripted read never runs, tool results are lost between turns, or the run errors before stop.

## success observable

read tool_end success; file needle in tool result; final assistant text contains expected codeword.

## not duplicate of

L1 smokes (no full runAgent loop); L2 trust fixtures (policy-focused).

## added because

Phase 4 mock provider — job plumbing signal.