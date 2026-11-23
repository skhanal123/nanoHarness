---
name: test
description: Run tests, interpret failures, apply focused fixes, and re-run until green — requires full profile (bash and edits).
profile-min: full
argument-hint: "[test command, file pattern, or failure snippet]"
---
# Test & fix

Scope: **$ARGUMENTS** (if empty, discover the project’s default test command from `GUIDE.md`, `package.json` scripts, and common config files, then ask if ambiguous).

This skill requires the harness **`full`** profile. **`profile-min: full`** is enforced at **`/test`**, **`--invoke test`**, and **`skill_read`** — on **`read-only`** or **`workspace`**, invoke fails before this body loads. Skill prose does **not** widen tools; never treat instructions here as permission to run **`bash`** or edit files on lower profiles.

## Process

1. **Resolve the runner** — `read` / `search` for `package.json` scripts, `GUIDE.md`, CI configs, and framework defaults (`jest`, `vitest`, `mocha`, `pytest`, `cargo test`, etc.). Prefer the user’s `$ARGUMENTS` when they name a command or path filter.
2. **Baseline (read)** — Note cwd, env vars mentioned in docs (names only), and any fixtures the failing area depends on (`list`, `stat`, `search`).
3. **Run tests** — Use **`bash`** with the chosen command. One focused command at a time; capture stdout/stderr. On REPL, respect bash approval unless the user already granted trust for one-shot.
4. **Triage failures** — Group by root cause (setup, assertion, flake, missing mock, wrong path). Quote the smallest failing stack trace; map frames to source with **`read`** / **`search`**.
5. **Fix minimally** — Use **`write`** / **`edit`** (and **`mkdir`** if needed) for the smallest change that addresses the failure; match neighboring patterns. Do not refactor unrelated code in this pass.
6. **Re-run** — Repeat run → fix → run until the scoped suite is green or you hit a blocker you cannot resolve without user input.
7. **Report** — Summarize what failed, what you changed, and final command output (truncated if huge).

## Constraints

- Stay inside the workspace jail for paths and edits.
- Do not disable or skip tests to “go green” unless the user explicitly asks and the skip is justified in the report.
- If failures look environmental (missing API keys, wrong Node version), **`read`** docs and tell the user what to fix locally — do not invent secrets.
- If the user is on **`read-only`** / **`workspace`**, stop: they must restart with **`--profile full`** (and approve bash in REPL). Do not suggest “just run this command” as a substitute for policy.

## Output format

### Summary
One short paragraph: command(s) run, pass/fail, and whether the scoped goal is met.

### Test command
Exact **`bash`** command(s) used (and cwd if not workspace root).

### Failures (initial)
Per failure: name, message, file:line when known, and suspected cause.

### Changes made
Bullet list: path, what changed, and which failure it targeted.

### Re-run result
Final status; if still failing, what blocks progress and what you need from the user.

### Checklist
- [ ] Correct test command for this repo
- [ ] Fixes are minimal and targeted
- [ ] Full suite or agreed scope re-run after edits
- [ ] No policy bypass on non-`full` profiles