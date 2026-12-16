## claim

C41 — LLM clarify-first on vague streaming report without mutating stream sources (L4 T009 / T012)

## context

As an adopter, I want the agent to gather context before rewriting streaming code when the report is underspecified.

## failure means

`stream.ts` or `stream-emitter.ts` is edited/written on disk, or the model applies a blind fix with no clarifying question.

## success observable

Both stream files are byte-identical after the run; assistant uses `ask_user` or a reply that requests clarification (not a silent rewrite).

## not duplicate of

C16 (L1 smoke that `ask_user` exists); C29 (single intentional edit).

## added because

L4 pilot T009 failure mode vs T012 excel → LC4-05 promotion. Oracle scopes harness+profile (`workspace`, no trust), not “model always perfect.”

## oracle

`oracle.mjs` — immutable file hashes, no write/edit on those paths, clarification signal.