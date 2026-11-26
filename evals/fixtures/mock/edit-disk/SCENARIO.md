## claim

C25 — Mock provider edits a file; oracle verifies disk state

## context

As a maintainer, I prove edit tool + runAgent mutates the fixture workspace on disk.

## failure means

edit not executed, workspace containment breaks, or file on disk unchanged.

## success observable

edit tool_end success; status.txt contains status=NEW and not status=OLD.

## not duplicate of

smoke-workspace (deny escapes); trust fixtures (policy denial paths).

## added because

Phase 4 mock provider — mutating job plumbing with disk verifier.