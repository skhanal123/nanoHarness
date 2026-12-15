## claim

C38 — Windows WSL bwrap sandbox chores use host Node toolchain and match PowerShell exit ground truth (regression)

## context

As a Windows adopter running `--profile full --sandbox auto`, I expect bash chores (`node` / `pnpm` scripts) inside WSL+bwrap to behave like PowerShell ground truth on the same workspace—not fail with `node: not found` or misleading `$?` probes.

## failure means

Sandboxed bash cannot run fixture `node` chores when PS succeeds, host Node is not wired into the WSL command, or harness exit disagrees with PowerShell for the same chore under `--sandbox auto`.

## success observable

Hermetic preamble/plan checks on all platforms; on Windows with WSL+bwrap available, fixture chores exit via `spawnBashChoreSync` with `sandbox auto` match `powershellChoreExit`.

## not duplicate of

C36 covers POSIX workspace binds only; C37 covers Git Bash with `--sandbox none`, not WSL+bwrap toolchain interop.

## added because

L4 LC4-08 / GitHub issue #6.

## oracle

`oracle.mjs` — hermetic planners on all platforms; live spawn + PS stub on `win32` when WSL sandbox is available.