## claim

C37 — Bash tool subprocess exit matches PowerShell ground truth for Windows chores (regression)

## context

As a Windows adopter, I score agent chores with PowerShell `pnpm test` (or equivalent) as ground truth while the agent runs commands through the bash tool (`--sandbox none` for spawn-layer parity).

## failure means

Harness-reported `[exit code: N]` disagrees with PowerShell `$LASTEXITCODE` for the same chore, or an L4-style `…; echo EXIT:$?` prompt leaves the bash process at 0 while the chore failed (T006r3 / issue #1).

## success observable

Hermetic command wrapping and Git Bash env helpers behave as specified; on Windows, fixture chores exit with the same code via `spawnBashChoreSync` and `powershellChoreExit`.

## not duplicate of

C12 smoke covers secret stripping only; C36 covers WSL bwrap binds, not bash exit metadata vs PowerShell.

## added because

L4 LC4-07 / backlog #2 / GitHub issue #1.

## oracle

`oracle.mjs` — hermetic helpers on all platforms; live spawn + PS stub on `win32` only.