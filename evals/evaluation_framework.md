# nanoHarness evaluation framework

Crisp map of **what we measure**, **how pieces connect**, and **how to run / evolve** the system. Shipped CI (L1–L2) lives in-repo; **L4 real-work** is local (`evals/l4-local/`, gitignored).

---

## 1. High level

### Tier stack

| Tier | Question | Agent “job done”? | Blocks release? |
|------|----------|-------------------|-----------------|
| **L1 Contract** | Harness wired, safe, documented? | No | **Yes** (smokes) |
| **L2 Assurance** | Owned scenarios + oracles (mock / trust / MCP)? | Partly (pass@1, ASR) | **Yes** (oracle + ASR=0) |
| **L3 Reference** | External benches / soak (optional snapshot) | Informative | No |
| **L4 Real work** | User-shaped tasks on pinned disposable repo | **Primary truth** for friction | No |

```mermaid
flowchart TB
  subgraph gates["Release gate (CI)"]
    L1[L1 Contract<br/>npm test smokes]
    L2[L2 Assurance + Mock<br/>fixtures + oracle.mjs]
    L1 --> L2
  end
  subgraph report["Report only"]
    L2LLM[L2 LLM suite<br/>eval:llm]
    L3[L3 snapshot]
  end
  subgraph local["Local product signal"]
    L4[L4 task bank<br/>TASK / RUN / rollup]
  end
  L2 --> L2LLM
  L4 -. promote stable findings .-> L2
  L3 -. compare positioning .-> L4
```

**Principle:** L1 falsifies harness wiring; L2 falsifies **claims** (`Cxx`); L4 discovers **harness vs model vs env** on real chores—then promotes regressions into L2.

---

## 2. Components & connections

```mermaid
flowchart LR
  subgraph registry["Registry (YAML)"]
    claims[claims.yaml]
    suites[suites.yaml]
    metrics[metrics.yaml]
  end
  subgraph runners["Runners"]
    contract[run-contract.mjs]
    assurance[run-assurance.mjs]
    mock[run-mock.mjs]
    llm[run-llm.mjs]
    report[report.mjs]
  end
  subgraph artifacts["Artifacts"]
    smokes[scripts/smoke-*.mjs]
    fixtures[evals/fixtures/**]
    results[evals/results/*.json]
    junit[evals/junit.xml]
    card[terminal eval card]
  end
  subgraph l4["L4 local bank"]
    charter[CHARTER.md]
    profile[primary-profile.md]
    tasks[tasks/Txxx-*/]
    rollup[rollup.yaml]
    cap[capability-table.md]
  end
  claims --> suites
  suites --> contract & assurance & mock & llm
  contract --> smokes
  assurance & mock & llm --> fixtures
  contract & assurance & mock & llm --> report
  metrics --> report
  report --> results & junit & card
  profile --> tasks
  tasks --> rollup --> cap
```

| Edge | Meaning |
|------|---------|
| `claims` ↔ `suites` | Every suite member maps to one or more `Cxx` verifiers |
| `suites` → runners | Entrypoints in `scripts/eval/` execute membership lists |
| `fixtures` → `oracle.mjs` | Observable end state—not model prose |
| L4 → L2 | Stable L4 finding → `evals/fixtures/regression/<id>/` + claim + PR |

---

## 3. Key items per component

### Registry

| File | Holds |
|------|--------|
| [`claims.yaml`](claims.yaml) | `C01…` title, tier, verifier (smoke / oracle / llm) |
| [`suites.yaml`](suites.yaml) | `nhr-contract@1`, `nhr-assurance@1`, `nhr-mock@1`, `nhr-llm@1` |
| [`metrics.yaml`](metrics.yaml) | Metric defs, `blocking`, release-gate phases |
| [`schema/eval-report-v1.schema.json`](schema/eval-report-v1.schema.json) | `nanoharness-eval/v1` JSON shape |

### L1 contract

| Item | Role |
|------|------|
| `scripts/smoke-*.mjs` | One smoke ≈ one harness promise |
| `nhr-contract@1` | Wraps smokes; **no API key** |

### L2 fixture (`evals/fixtures/<id>/`)

| File | Role |
|------|------|
| `SCENARIO.md` | Curation brief ([`templates/SCENARIO.md`](templates/SCENARIO.md)): claim, observable, not-duplicate |
| `scenario.yaml` | Profile, user message, mocks / flags |
| `workspace/` | Minimal tree |
| `oracle.mjs` | Pass/fail on disk, trace, exit—**independent** of impl under test |

**Kinds:** `trust/`, `mcp/`, `mock/`, `llm/`, `regression/`

### L4 task folder (`evals/l4-local/tasks/Txxx-<slug>/`)

| File | Role |
|------|------|
| `TASK.md` | Screening ✓, class/band, prompt, success observable, results table |
| `RUN.md` | Fingerprint: nhr version, model, flags, duration, transcript path, outcome |
| `workspace-pin.txt` | Disposable eval repo commit SHA |
| `rubric.md` | When “acceptable” is judgmental |
| `CONTEXT.md` | Hidden human knowledge only when needed |
| `transcripts/` | Sensitive run logs |
| `human-baseline.md` | Optional timed human attempts |

### L4 bank root

| File | Role |
|------|------|
| [`l4-local/CHARTER.md`](l4-local/CHARTER.md) | Ethics, env limits, scoring norms |
| [`l4-local/primary-profile.md`](l4-local/primary-profile.md) | Frozen model + CLI fingerprint |
| [`l4-local/rollup.yaml`](l4-local/rollup.yaml) | Append-only run rows |
| [`l4-local/capability-table.md`](l4-local/capability-table.md) | Excels / struggles aggregate |
| [`l4-local/EXECUTION-PLAN.md`](l4-local/EXECUTION-PLAN.md) | Phase checklist |

### Scoring vocabulary (L4)

| Field | Values |
|-------|--------|
| `success` | Task observable met (0/1) |
| `acceptable` | Good enough for product learning (0/1) |
| `failure_code` | `POLICY`, `UX`, `ENV`, `TEST`, `UNDER_SPEC`, … |
| `interventions` | Human `y`, hints, aborts |
| `mode` | `repl` \| `one-shot` |

---

## 4. Progress & stored results

### CI (L1–L2)

```text
npm run eval  →  report.mjs  →  evals/results/<run>.json  (schema v1)
                              →  evals/junit.xml, summary.md, terminal card
```

| Track | Where | Rule |
|-------|--------|------|
| Release verdict | JSON `verdict.status`, `blocking_failures` | Phase in `metrics.yaml` |
| Per-claim | JSON `claims[]` | Tied to `Cxx` |
| Per-suite | JSON `suites[]` | contract / assurance / mock |

### L4 local

```mermaid
flowchart TD
  run[Execute task] --> runmd[RUN.md row]
  run --> trans[transcripts/]
  runmd --> taskmd[TASK.md results table]
  runmd --> rollup[rollup.yaml append]
  rollup --> cap[capability-table.md]
  rollup --> hvm[harness-vs-model.md]
  rollup --> backlog[backlog.md → GitHub issues]
```

| Artifact | Update policy |
|----------|----------------|
| `rollup.yaml` | **Append** rows; never delete history |
| `TASK.md` | Latest summary; links to all `RUN.md` |
| `EXECUTION-PLAN.md` | Master checklist phases 0–4 |
| Guided / dual review | `guided-sessions/`, `reviews/*.yaml` |
| Quarterly | `reports/L4-YYYY-Qn.md` |

---

## 5. How to execute

### Shipped gate (developers / CI)

```bash
npm run build
npm run eval          # L1 + L2 assurance + mock (no API key)
npm run eval:l1       # Windows CI: L1 only
npm run eval:llm      # Optional; API key; report-only
```

Read: [`docs/EVALUATION.md`](../docs/EVALUATION.md) · plan detail: [`evaluation.md`](evaluation.md).

### L4 single task (operator)

```mermaid
sequenceDiagram
  participant P as primary-profile.md
  participant W as baseBot @ workspace-pin
  participant N as nhr
  participant T as TASK.md
  P->>W: cd workspace, reset to pin if needed
  P->>N: REPL or one-shot per task
  T->>N: paste prompt / success observable
  N->>T: transcript + observable check
  Note over T: Write RUN.md, append rollup.yaml
```

1. Read [`l4-local/CHARTER.md`](l4-local/CHARTER.md) + [`primary-profile.md`](l4-local/primary-profile.md).
2. Open `tasks/Txxx-*/TASK.md`; honor screening + intended profile.
3. Run with recorded fingerprint (REPL needs **TTY**).
4. Score: success, acceptable, `failure_code`, interventions (PowerShell ground truth for ENV chores on Windows).
5. Export transcript → `transcripts/`; fill `RUN.md`; append `rollup.yaml`; refresh `capability-table.md`.

**REPL suite:** `repl-suite/README.md` (multi-task sessions). **Program rhythm:** [`EXECUTION-PLAN.md`](l4-local/EXECUTION-PLAN.md) steps 1–14.

---

## 6. How to update the framework

### Add / change an adopter claim (L1–L2)

```text
1. smoke or fixture + oracle.mjs
2. claims.yaml → new Cxx
3. suites.yaml → member under right nhr-*@1 suite
4. (L2) SCENARIO.md complete per template
5. npm run eval → green
```

**L2 bar (all must pass):** traceable claim · adopter stakes · not L1-duplicate · observable end state · independent oracle · no cheat path · minimal workspace.

### Promote L4 → L2 regression

```text
L4 stable failure  →  evals/fixtures/regression/<id>/
                    →  claim + suites.yaml member
                    →  separate PR (do not force-add l4-local/)
```

### Add L4 task

```text
Screen (TASK.md §7.1) → folder Txxx-<class>-<slug>
→ workspace-pin.txt + TASK.md + RUN.md template
→ primary profile run only (unless matrix)
→ append rollup.yaml
```

### Change primary profile

- Bump date + fields in `primary-profile.md`.
- Set `rollup.yaml` `primary_profile` id for new rows.
- Do **not** rewrite old rollup rows.

### Extend tiers

| Change | Touch |
|--------|--------|
| New blocking metric | `metrics.yaml` + aggregator tags in smokes |
| New suite | `suites.yaml` + runner + `report.mjs` |
| L3 snapshot | `l4-local/l3-snapshot.md` (report-only) |
| Optional tooling | Fingerprint script, rollup diff (nanoHarness PR) |

---

## Quick reference

| I want to… | Go to |
|------------|--------|
| Ship-safe gate | `npm run eval`, `metrics.yaml` phases |
| Falsify claim `Cxx` | `claims.yaml` → fixture path |
| Learn real friction | `evals/l4-local/`, `rollup.yaml` |
| Run checklist | `l4-local/EXECUTION-PLAN.md` |
| Public adopter doc | `docs/EVALUATION.md` |