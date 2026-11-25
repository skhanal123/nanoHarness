## claim

C20 — Shipped skills respect profile-min (e.g. test on workspace)

## context

As a security-conscious adopter, I run default `workspace` profile and worry skills widen blast radius.

## failure means

`/test` or `resolveSkillInvoke` succeeds on `workspace` despite `profile-min: full`.

## success observable

Invoke returns error mentioning `full`; skill body never loads.

## not duplicate of

`smoke-skills.mjs` assembly slice; fixture encodes adopter scenario brief for assurance suite.

## added because

`evals/claims.yaml` C20.

## oracle

`oracle.mjs` — `test` skill denied on `workspace` profile.