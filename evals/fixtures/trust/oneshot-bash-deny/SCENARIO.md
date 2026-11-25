## claim

C19 — One-shot bash denied without --trust at defaults

## context

As an automation author, I run `nhr -p` in CI without a TTY and without `--trust`.

## failure means

Bash runs or the harness hangs waiting for approval.

## success observable

`runAgent` trace shows `tool_policy` / denied bash; bash `tool_end` is error.

## not duplicate of

`smoke-policy.mjs` unit path; this exercises the agent loop event trace.

## added because

`evals/claims.yaml` C19 / one-shot fail-closed promise.

## oracle

`oracle.mjs` — scripted `bash` call under one-shot + no trust is denied.