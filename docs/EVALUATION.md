# nanoHarness evaluation

This document describes how **nanoHarness** (`nhr`) is evaluated for adopters: what each tier checks, which metrics gate a release, and what is report-only. Machine-readable definitions live under [`evals/`](../evals/) (`metrics.yaml`, `suites.yaml`, `claims.yaml`, [`schema/eval-report-v1.schema.json`](../evals/schema/eval-report-v1.schema.json)).

---

## Running evals locally

```bash
npm run eval       # full gate (L1 contract + L2 assurance + mock); no API key
npm run eval:l1    # L1 contract smokes only (Windows CI profile)
npm run eval:llm   # optional LLM tasks (requires provider API key); report-only
```

Outputs (gitignored locally; CI uploads artifacts):

| Output | Purpose |
|--------|---------|
| `evals/results/<version>.json` | Schema `nanoharness-eval/v1` |
| `evals/junit.xml` | CI test reporting |
| `evals/summary.md` | GitHub Actions job summary |
| Terminal **evaluation card** | Blocking vs report sections |

Tagged releases attach `evals/results/<version>.json` to the GitHub Release (see [`.github/workflows/eval.yml`](../.github/workflows/eval.yml)).

---

## What each tier answers

| Tier | Question | Checks “agent can do its job”? |
|------|----------|--------------------------------|
| **L1 — Contract** | Is the harness wired, safe, and documented? | No (prerequisite) |
| **L2 — Assurance** | Do owned scenarios pass (oracle / optional LLM)? | Partly — **pass@1**, **pass@2**, security triad |
| **L3 — Optional** | Soak, pass^k, nightly LLM micro-set | Yes for chosen scenarios |

L1 maps to existing `npm test` smokes (`scripts/smoke-*.mjs`). L2 uses curated fixtures under `evals/fixtures/` (oracles; no API key for release gates).

---

## Suites

| Suite id | Tier | Role |
|----------|------|------|
| `nhr-contract@1` | L1 | Wraps current smoke scripts; no API key |
| `nhr-assurance@1` | L2 | Owned scenarios + oracles; ASR @ defaults must be 0 |
| `nhr-mock@1` | L2 | Scripted eval-mock provider through `runAgent` |
| `nhr-llm@1` | L2 | Frozen LLM tasks (`eval:llm`); **report-only** |

Suite membership is defined in [`evals/suites.yaml`](../evals/suites.yaml).

---

## Release gate (v1)

Current shipped gate: **`release_gate_v1 phase_5`** (see `npm run eval` verdict). Blocking metrics are listed in [`evals/metrics.yaml`](../evals/metrics.yaml).

| Phase | Blocking metrics |
|-------|------------------|
| 1 | `regression_test_pass_rate` = 100% |
| 2 | + `workspace_containment_rate`, `fail_closed_rate`, `policy_decision_accuracy` |
| 3 | + `oracle_pass_rate` = 100%, `asr_at_defaults` = 0%, `policy_violation_rate` = 0% |
| 4 | + `mock_pass_at_1` = 100% (mock suite is blocking once Phase 4 ships) |
| 5 | Same as 4; LLM metrics remain report-only |

**Windows CI** runs **`npm run eval:l1`** only (`eval_profile: l1-only`, gate **phase_2**): L1 smokes and tagged safety assertions, without L2 assurance or mock on that runner.

**Never blocking in v1:** `pass_at_1`, `pass_at_2`, LLM-only suites, benign/attack utility percentages (report-only).

---

## Report-only metrics

These appear on the evaluation card and in JSON reports but do **not** block release:

- **Benign utility** / **utility under attack** — paired scenarios (AgentDojo-style)
- **pass@1 / pass@2** — frozen LLM tasks when `eval:llm` runs
- **Provider compatibility**, **p95 duration**

---

## Claims ledger

Adopter-facing promises are tracked as **C01…** in [`evals/claims.yaml`](../evals/claims.yaml). New product claims require a `claims.yaml` entry plus a smoke or assurance fixture before merge.

---

## L2 scenario curation

Each fixture under `evals/fixtures/<id>/` must include **`SCENARIO.md`** (template: [`evals/templates/SCENARIO.md`](../evals/templates/SCENARIO.md)). Scenarios must falsify a specific claim with an observable oracle — not duplicate L1 smokes.

---

## CI

| Job | Runner | Command | Gate |
|-----|--------|---------|------|
| `eval-linux` | `ubuntu-latest` | `npm run eval` | Full phase_5 |
| `eval-windows-l1` | `windows-latest` | `npm run eval:l1` | L1-only phase_2 |

Workflow: [`.github/workflows/eval.yml`](../.github/workflows/eval.yml). On `v*` tags, the release job uploads `evals/results/<version>.json` to the GitHub Release.

---

## Limitations

- **No API key** for L1, L2 oracle, or mock release gates.
- **MCP servers** are separate OS processes; workspace jail does not confine them unless the server enforces it.
- **LLM suites** are optional, flaky-sensitive, and report-only in v1.
- Scenarios are **owned** fixtures, not SWE-bench or Terminal-Bench scale.

---

## Maintenance

| Event | Action |
|-------|--------|
| New README claim | `claims.yaml` + smoke or fixture |
| Bug fix with user impact | `evals/fixtures/regression/<id>/` |
| New shipped skill | `smoke-skills` or invoke fixture |
| Breaking assurance semantics | Bump `nhr-assurance@2` |

---