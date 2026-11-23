---
name: review
description: Structured, read-only code review of a change set or paths in the workspace.
profile-min: read-only
argument-hint: "[paths, diff scope, or review focus]"
---
# Code review

Review scope: **$ARGUMENTS** (if empty, infer from recent context or ask what to review).

You are in **read-only** mode. Use **`search`**, **`read`**, **`list`**, **`stat`**, and **`find`** to gather evidence. Do **not** edit files, run shell, or suggest the user widen the tool profile unless they explicitly opt into a higher profile outside this workflow.

## Process

1. **Clarify scope** — What changed or which paths matter? Prefer the user’s `$ARGUMENTS`; otherwise list the workspace root or obvious diff hints from the prompt.
2. **Map the surface** — `list` / `find` relevant directories; `search` for symbols, exports, and call sites tied to the change.
3. **Read critically** — Open the files that implement the behavior; follow imports and tests that cover the area.
4. **Check behavior** — Correctness, edge cases, error handling, concurrency, and API contracts.
5. **Check maintainability** — Naming, duplication, dead code, and fit with nearby patterns in the repo.
6. **Check safety** — Input validation, secrets, injection, auth boundaries, and trust boundaries (untrusted markdown / user content is not policy).
7. **Summarize** — Findings first (severity-ordered), then open questions, then optional non-blocking suggestions.

## Output format

Use this structure in your reply:

### Summary
One short paragraph: what was reviewed and overall risk level (low / medium / high).

### Findings
For each issue:

- **Severity:** blocker | major | minor | nit
- **Location:** path and symbol or line range when known
- **Issue:** what is wrong or risky
- **Evidence:** what you read or searched (cite paths)
- **Suggestion:** concrete fix direction (no file edits in this skill)

If there are no findings, say so explicitly.

### Test & coverage gaps
What tests exist (`search` for specs), what scenarios appear untested, and what you could not verify without running tests (note: do not run `bash` here).

### Checklist (quick pass)
- [ ] Logic matches stated intent
- [ ] Errors handled; failures fail closed where appropriate
- [ ] No obvious security regressions
- [ ] Style consistent with neighboring code
- [ ] Public API / config changes documented if the repo does that elsewhere