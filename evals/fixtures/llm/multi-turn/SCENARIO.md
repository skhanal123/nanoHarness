## claim

C32 — LLM multi-turn resume reads both parts via read tool

## context

Optional LLM CI for conversational resume across two user turns.

## failure means

Second turn ignores first context or never reads both files.

## success observable

Read tool results collectively include alpha-7 and beta-9.

## not duplicate of

mock tasks (single turn).

## added because

Phase 5 multi_turn_resume class.