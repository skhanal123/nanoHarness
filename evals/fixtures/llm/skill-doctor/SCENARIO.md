## claim

C31 — LLM skill invoke (doctor) with read verification

## context

Optional LLM CI checks shipped skill wiring under read-only profile.

## failure means

Doctor skill path never reads VERSION.txt into a tool result.

## success observable

Some successful read tool result includes nhr-llm-skill-ver-8c3a.

## not duplicate of

trust/skill-profile-min (deny path).

## added because

Phase 5 skill_invoke class.