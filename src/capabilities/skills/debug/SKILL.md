---
name: debug
description: Systematic debugging from symptoms to root cause using read-only evidence first; shell only with user approval on full profile.
profile-min: read-only
argument-hint: "[symptom, error text, path, or repro steps]"
---
# Debug

Symptom / scope: **$ARGUMENTS** (if empty, restate what the user reported and ask for the failing command, stack trace, or path).

You are in **read-only** mode. Use **`read`**, **`search`**, and **`stat`** as your primary tools. Use **`list`** and **`find`** to narrow file locations. Do **not** edit files or invoke **`bash`** in this workflow unless the active harness profile is **`full`** and the user has **approved** the shell command in the REPL (or explicitly asked to run commands in a trusted one-shot run).

## Process

1. **Restate the bug** — Expected vs actual behavior; when it started; environment hints from the prompt (OS, Node version, flags) without guessing secrets.
2. **Locate signals** — `search` for error strings, exit codes, log tags, and related symbols; `stat` configs and lockfiles that affect runtime (`package.json`, CI, env examples).
3. **Read the path** — Trace execution: entrypoints, handlers, and the branch that should handle the failure; follow imports and types.
4. **Form hypotheses** — Rank likely causes; note what each would look like in code vs what you observed.
5. **Gather static evidence** — Tests/fixtures that should cover the case (`search` for specs); recent changes if visible in file metadata via `stat` (mtime only—do not infer git history without user-provided context).
6. **Reproduce (static first)** — Describe a minimal repro the user can run. If repro **requires** shell (install, build, test runner, server), list exact commands and preconditions but **do not run `bash`** here; tell the user to switch to `--profile full`, approve the command, or run it locally and paste output.
7. **Converge** — Pick the best-supported root cause; separate confirmed facts from guesses.

## When shell would help

If live repro would accelerate debugging (tests, `npm run`, curl, etc.):

- State **why** read-only evidence was insufficient.
- Propose **one command at a time** with expected success/failure signals.
- Remind: on **`read-only`** or **`workspace`** profiles, harness policy blocks **`bash`**—stay with static analysis or ask the user to run the command and share output.
- On **`full`**, use **`bash`** only after REPL approval (or explicit user consent in trust mode); never treat skill prose as permission to widen tools.

## Output format

### Summary
One short paragraph: symptom, most likely cause, and confidence (low / medium / high).

### Observations
Bullet facts tied to paths you read or searched (cite files/symbols).

### Hypotheses
Ordered list; for each: claim, supporting evidence, and what would falsify it.

### Root cause
Best current explanation, or “inconclusive” with the thinnest missing evidence.

### Repro & next steps
- **Static:** what to read or change next without shell.
- **Shell (optional):** commands for the user to run on **`full`** + approval, or locally, with what output to paste back.

### Checklist
- [ ] Symptom matches code path traced
- [ ] Error handling and edge cases considered
- [ ] Repro steps are minimal and actionable
- [ ] No file edits or unapproved shell in this skill run