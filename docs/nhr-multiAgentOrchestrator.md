# nanoHarness multi-agent orchestrator (`--mode orchestrator`)

How **nhr** runs a **parent orchestrator** that delegates bounded work to **nested worker agents** via structured handoff packets—without copying the parent chat transcript into workers. Behavior and contracts are described here; implementation lives under `src/orchestrator/` and `src/tools/delegate-task.ts`.

---

## 1. Motivation

| Situation | Harness goal |
|-----------|----------------|
| One long REPL thread mixes planning, exploration, and implementation | Let a **coordinator** delegate focused tasks while keeping a lean parent context |
| Forking full tool transcripts into sub-agents blows context and leaks noise | Exchange only **`HandoffDelegationPacket`** / **`HandoffResultPacket`** (`nhr-handoff/1.0.0`) |
| Workers need different personas and tool ceilings | **Swappable role cards** (`explorer`, `reviewer`, `default`, …) with profile caps |
| Delegation must not bypass parent trust or profile | Nested runs use **`trust: false`**, **`effectiveProfileForRole`**, and the same bash/MCP/sandbox wiring as the parent session |

**Product stance:** Orchestration is **synchronous, in-process nesting**—`delegate_task` blocks until the worker calls `submit_handoff_result` or exhausts turns. There is no separate worker process, queue, or parallel fan-out API yet.

```mermaid
flowchart LR
  subgraph parent["Orchestrator (REPL)"]
    ORCH[orchestrator role card]
    DT[tool: delegate_task]
    HIST[parent messages]
  end
  subgraph worker["Nested worker"]
    SYS[worker system stack]
    USER[delegation user packet]
    TOOLS[role-scoped tools]
    SH[submit_handoff_result]
  end
  ORCH --> DT
  HIST --> ORCH
  DT -->|HandoffDelegationPacket| USER
  DT -->|runDelegatedWorker| SYS
  SYS --> TOOLS
  TOOLS --> SH
  SH -->|HandoffResultPacket JSON| DT
```

**What orchestration does *not* replace**

| Layer | Scope |
|-------|--------|
| **Single-agent default** | `--mode single` (default) — no `delegate_task`; ordinary coding worker |
| **Prompt enforcement** | `scope_paths` and constraints are **guidance** in the worker user message; filesystem jail and profile still enforce boundaries |
| **One-shot automation** | `delegate_task` is **denied** in `-p` mode (interactive REPL orchestrator only) |
| **MCP / sandbox semantics** | Workers share parent MCP extensions and sandbox/bash policy; orchestration does not wrap MCP children |

---

## 2. Design

1. **Three agent modes** — `single` (default top-level), `orchestrator` (parent with `delegate_task`), `worker` (nested only; exposes `submit_handoff_result`).
2. **Handoff, not transcript fork** — Workers start with a single formatted user message (`formatWorkerUserMessage`) built from the delegation packet. The parent REPL history never crosses the boundary.
3. **Role-driven tool ceilings** — Each shipped role has a **`profileCeiling`**; the effective worker profile is `min(parent session profile, role ceiling)` (`effectiveProfileForRole`).
4. **No privilege widening** — Delegated workers always run with **`trust: false`** even when the parent session uses `--trust`.
5. **Sync completion** — Successful worker runs end when `submit_handoff_result` succeeds; the agent loop stops on that tool via `onToolExecuted`.

| `--mode` | Parent role card | Orchestration tools |
|----------|------------------|---------------------|
| `single` | `default` | — |
| `orchestrator` | `orchestrator` | `delegate_task` (if role `canDelegate`) |

| Worker `role_id` | Profile ceiling | Typical use |
|------------------|-----------------|-------------|
| `explorer` | `read-only` | Map repo, search, summarize |
| `reviewer` | `read-only` | Audit / review findings |
| `documenter` | `workspace` | Docs and comments (no shell) |
| `default` | `full` | Features, bugs, refactors |
| `tester` | `full` | Run/fix tests |

Roles with **`canDelegate: true`** (`orchestrator` only) cannot be passed as `delegate_task.role_id`.

**CLI constraint:** `--mode orchestrator` is incompatible with **`--profile read-only`** (nested delegation needs a non-read-only parent).

---

## 3. Implementation

### Handoff contract (`src/prompt/handoff.ts`)

Version string: **`nhr-handoff/1.0.0`**.

**Delegation** (orchestrator → worker):

| Field | Purpose |
|-------|---------|
| `task_id` | Correlates result; generated per call (`newTaskId`) unless eval fixes it |
| `goal` | Required outcome (one bounded task) |
| `constraints` | Optional policy/style bullets |
| `scope_paths` | Optional workspace-relative paths (manifest + user packet) |
| `role_id` | Shipped worker role; default `default` |

**Result** (worker → orchestrator via tool return):

| Field | Purpose |
|-------|---------|
| `task_id` | Must match active delegation |
| `status` | `completed`, `failed`, `blocked`, `cancelled`, … |
| `summary` | Short narrative for the parent |
| `blockers`, `artifacts` | Optional structured follow-ups |

`delegate_task` returns `formatHandoffResultForTool` (JSON including `version`).

### Nested run (`runDelegatedWorker`)

Entry: `src/orchestrator/runtime.ts`.

```mermaid
flowchart TD
  DT([delegate_task.execute]) --> BUILD[buildDelegationPacket]
  BUILD --> NEST[runDelegatedWorker]
  NEST --> TS[buildToolset agentMode worker]
  NEST --> AP[assemblePrompt worker + scopePaths]
  NEST --> RA[runAgent fresh messages]
  RA -->|submit_handoff_result ok| CAP[captureHandoffResult]
  CAP --> RET([JSON HandoffResultPacket])
  RA -->|no handoff| FAIL[failed summary]
```

Steps in code:

1. Validate `role_id`; compute **`workerProfile`** from parent profile + role ceiling.
2. **`assemblePrompt`** with `agentMode: "worker"`, `delegationTaskId`, `scopePaths`.
3. **`beginWorkerHandoff(task_id)`** before `runAgent`; **`endWorkerHandoff`** in `finally`.
4. **`maxTurns`** default **16** per delegation.
5. Parent **`onPolicyPrompt`** / **`onEvent`** propagate into the nested loop (REPL approvals apply to worker tool calls).

### Tools

| Tool | Mode | Behavior |
|------|------|----------|
| **`delegate_task`** | `orchestrator` REPL | Parses args (`parseDelegateTaskArgs`), builds packet, awaits `runDelegatedWorker` |
| **`submit_handoff_result`** | `worker` | Validates packet, `captureHandoffResult`; ends nested run when successful |

Handoff capture (`src/orchestrator/worker-handoff.ts`) ties `submit_handoff_result` to the active `task_id`; mismatches or calls outside a delegation throw.

---

## 4. Wiring

```mermaid
flowchart TB
  CLI[main.ts --mode orchestrator]
  CLI --> CTX[setOrchestratorParentContext]
  CLI --> REG[buildToolset + orchestrator role]
  CLI --> PROMPT[assemblePrompt orchestrator]
  REG --> LOOP[REPL agent loop]
  PROMPT --> LOOP
  LOOP --> POL[policy: delegate_task allow in REPL only]
  POL --> DT[delegate_task]
  DT --> CTX
  CTX --> NEST[runDelegatedWorker]
  REPL[patchOrchestratorParentContext onPolicyPrompt] --> CTX
```

### Limits

| Topic | Current behavior |
|-------|------------------|
| Concurrency | One nested worker per `delegate_task` call; calls are sequential from the parent’s perspective |
| Persistence | Worker turns are **not** appended to the parent SQLite session as a separate thread |
| One-shot | Use `--mode single` for `-p`; orchestrator mode is REPL-only at the policy layer |

---

**Source layout:** `src/orchestrator/` (`runtime.ts`, `roles.ts`, `worker-handoff.ts`), `src/tools/delegate-task.ts`, `src/tools/submit-handoff-result.ts`, `src/prompt/handoff.ts`, `src/prompt/roles.ts`, `src/prompts/roles/orchestrator.md`, wired from `src/main.ts`, `src/tools/registry.ts`, and `src/agent/policy.ts`.