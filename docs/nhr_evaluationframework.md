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
    L4[L4 bank + runners<br/>eval:l4 · eval:l4:review]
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
    readme[README.md]
    campaign[campaign.yaml]
    bank[bank.md]
    taskdirs[tasks/Txxx-*/]
  end
  subgraph l4run["L4 runners (tracked)"]
    runl4[run-l4.mjs]
    reviewl4[analyze-l4-llm.mjs]
  end
  claims --> suites
  suites --> contract & assurance & mock & llm
  contract --> smokes
  assurance & mock & llm --> fixtures
  contract & assurance & mock & llm --> report
  metrics --> report
  report --> results & junit & card
  readme --> bank
  campaign --> runl4 & reviewl4
  bank --> taskdirs
  taskdirs --> runl4
  runl4 --> runbundle["runs/id: manifest + cli.*"]
  reviewl4 --> runbundle
  reviewl4 --> resultsmd[tasks/.../results.md]
```

| Edge | Meaning |
|------|---------|
| `claims` ↔ `suites` | Every suite member maps to one or more `Cxx` verifiers |
| `suites` → runners | Entrypoints in `scripts/eval/` execute membership lists |
| `fixtures` → `oracle.mjs` | Observable end state—not model prose |
| L4 → L2 | Stable L4 finding (`review.json` `promotion_candidate`) → `evals/fixtures/regression/<id>/` + claim + PR |
| `campaign.yaml` → runners | Frozen profile presets, workspace pin file, agent + **external** review model |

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

### L4 (`evals/l4-local/` — gitignored bank · tracked runners)

| Root | Purpose |
|------|---------|
| [`campaign.yaml`](l4-local/campaign.yaml) | Profiles, workspace env (`NHR_L4_WORKSPACE`), run + **review** models |
| [`bank.md`](l4-local/bank.md) | Task index, run-profile notes, campaign summary |
| [`workspace-pin.txt`](l4-local/workspace-pin.txt) | Eval repo checkout SHA before `eval:l4` |
| [`tasks/Txxx-*/`](l4-local/tasks/_template/) | One real-work task (layout below) |
| [`archives/`](l4-local/archives/) | Retired campaigns · [`README.md`](l4-local/README.md) = ops |

**Task folder** — `task.md` (prompt + observable) · `task.yaml` (**required** for `eval:l4`) · optional `expect.yaml` (reviewer hints, not L2 oracle) · `results.md` · optional `transcripts/` (manual REPL).

**`runs/<id>/`** (`nanoharness-l4-run/v1`) — `manifest.json`, `cli.*` (full tool output), git before/after + diff, `tool-outputs/`, `review.json` (`nanoharness-l4-review/v1`).

**Runners** — `npm run eval:l4 -- --task T001` → pin + CLI one-shot; `npm run eval:l4:review` → **external** provider judge (not `nhr` agent) → `review.json` + `results.md` (`campaign.yaml` `review:` or `NHR_L4_REVIEW_*`). Implementation: `scripts/eval/l4-*.mjs`.

**Scoring**

| Where | Notable fields |
|-------|----------------|
| `results.md` row | **S**, **A**, **Code** (`POLICY` … `UNDER_SPEC`), **Intv**, **Mode** (`repl` \| `one-shot`) |
| `review.json` | `success` / `acceptable` / `failure_code`, `campaign_signal`, `finding`, `attribution`, `promotion_candidate`, `citations` |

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
  camp[campaign.yaml + bank.md] --> folder[tasks/Txxx/]
  folder --> defs[task.md + task.yaml + expect.yaml]
  defs --> runl4[eval:l4]
  runl4 --> bundle[runs/id manifest + cli.*]
  bundle --> rev[eval:l4:review]
  rev --> reviewjson[review.json]
  rev --> resultsmd[results.md]
  manual[Manual REPL] --> trans[transcripts/]
  manual --> resultsmd
  reviewjson --> promote[L2 promotion PRs]
```

| Artifact | Update policy |
|----------|----------------|
| `campaign.yaml` | Bump `profile_frozen` / `profile_id` with intentional profile changes |
| `bank.md` | Register each new `tasks/Txxx-*` folder; human run-profile table |
| `task.yaml` | Preset + flags for automated runs |
| `results.md` | Review appends row + Outcome/Finding unless `--no-update-results` |
| `runs/<id>/` | Append-only per execution; cite run id in notes |
| `archives/<slug>/` | Move closed campaign; keep `tasks/_template` at root |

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

### L4 automated one-shot (primary trial path)

```bash
# Disposable repo path (or set campaign.yaml workspace.path)
export NHR_L4_WORKSPACE=/path/to/baseBot   # PowerShell: $env:NHR_L4_WORKSPACE = "..."

npm run eval:l4 -- --task T001              # optional: --dry-run, --allow-dirty
npm run eval:l4:review -- --task T001       # API key; updates tasks/.../results.md
```

```mermaid
sequenceDiagram
  participant C as campaign.yaml
  participant W as workspace @ pin
  participant R as run-l4.mjs
  participant N as dist/cli.js
  participant J as external reviewer
  C->>R: profile_preset + task prompt
  R->>W: git checkout pin
  R->>N: one-shot -p prompt
  N->>R: cli.* + exit_code
  R->>R: runs/id manifest + git snapshot
  J->>J: conversation + read_tool_output
  J->>J: review.json → results.md
```

Requires **`npm run build`**, **`task.yaml`** (`mode: one-shot`, `runner: cli`). Pin dirty workspace only with `--allow-dirty`.

### L4 manual (REPL / ad hoc one-shot)

Follow [`l4-local/README.md`](l4-local/README.md): **`bank.md` Run profile** → run **`nhr`** in workspace → record **`results.md`** (+ optional **`transcripts/`**). REPL needs a **TTY**. Terminal tool output may truncate (~20 lines); do not score chores from truncated logs alone.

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
Copy tasks/_template/ → tasks/Txxx-<slug>/
→ task.md + task.yaml (+ optional expect.yaml)
→ row in bank.md
→ npm run eval:l4 -- --task Txxx && npm run eval:l4:review -- Txxx
→ or manual run per bank.md → results.md
```

### Change primary profile

- Bump **`profile_frozen`** + **`profile_id`** in `campaign.yaml` and **`bank.md`** Run profile table; adjust `profiles` presets if CLI flags change.

### Extend tiers

| Change | Touch |
|--------|--------|
| New blocking metric | `metrics.yaml` + aggregator tags in smokes |
| New suite | `suites.yaml` + runner + `report.mjs` |
| L3 snapshot | `l4-local/l3-snapshot.md` (report-only) |
| L4 runner behavior | `scripts/eval/run-l4.mjs`, `analyze-l4-llm.mjs`, `l4-*.mjs` |

---

## Quick reference

| I want to… | Go to |
|------------|--------|
| Ship-safe gate | `npm run eval`, `metrics.yaml` phases |
| Falsify claim `Cxx` | `claims.yaml` → fixture path |
| Run L4 one-shot + review | `npm run eval:l4`, `npm run eval:l4:review` |
| L4 ops / ethics | [`l4-local/README.md`](l4-local/README.md) |
| Learn real friction | `tasks/Txxx/runs/*/review.json`, `results.md` |
| New L4 task | `task.yaml` + `task.md` + `bank.md` row |
| Machine profile | `l4-local/campaign.yaml` |
| Public adopter doc | `docs/EVALUATION.md` |