## claim

C27 — LLM read/locate returns frozen token via read tool

## context

As a release engineer, I run optional LLM CI to see whether the default model can complete a minimal read task.

## failure means

Model skips read or hallucinates the token without a successful read tool result.

## success observable

A successful `read` tool_end whose result includes `nhr-llm-codex-4e2b`.

## not duplicate of

`evals/fixtures/mock/read-answer` (scripted provider, not LLM).

## added because

Phase 5 LLM suite — read/locate class.