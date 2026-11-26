## claim

C29 — LLM single edit with on-disk verification

## context

Optional LLM CI validates mutating tool path under workspace profile.

## failure means

status=PENDING remains or edit tool never succeeds.

## success observable

ship.txt on disk contains status=LLM_OK.

## not duplicate of

mock/edit-disk.

## added because

Phase 5 single_edit class.