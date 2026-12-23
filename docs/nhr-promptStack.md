# nanoHarness prompt stack (`nhr-prompt`)

How **nhr** composes the **system prompt** from shipped layers, per-run facts, optional repo material, and role cards. Behavior and wiring are described here; implementation lives under `src/prompt/`, `src/prompts/`, and `assemblePrompt` in `src/prompt/assemble.ts`.

**Versioning:** the shipped stack is tagged with an id like `nhr-prompt/<major>.<minor>.<patch>` (code: `PROMPT_VERSION`). Multi-agent **handoff packets** use a separate contract such as `nhr-handoff/<major>.<minor>.<patch>` (`src/prompt/handoff.ts`) — not part of the composed system string, but paired with worker runs.

---

## 1. Motivation

| Situation | Harness goal |
|-----------|----------------|
| Models need stable product rules (tools, precedence, untrusted repo prose) | Ship a **kernel** that is identical for every workspace and not overridable from `GUIDE.md` |
| Each run differs by profile, sandbox, MCP, skills, and REPL vs one-shot | Inject a **runtime manifest** of facts so the model does not guess what is allowed |
| Teams want repo conventions without bloating every turn | Optional **`GUIDE.md`** (L2) — small, delimited, byte-capped |
| On-demand workflows should not stuff full `SKILL.md` bodies into context by default | **L1.5 catalog** — metadata only; bodies load on user `/name` or `skill_read` |
| Orchestrated sessions need different personas without forking the kernel | **Swappable role cards** (worker, orchestrator, reviewer, …) after manifest + catalog |

**Product stance:** Prompt text **informs** the model; **enforcement** stays in code — profile allowlists, workspace jail, bash/MCP policy, sandbox spawn planning, one-shot fail-closed. The kernel and manifest both say this explicitly so `GUIDE.md` and skill prose cannot “talk around” safety.

```mermaid
flowchart LR
  subgraph compose["assemblePrompt"]
    L0[L0 kernel.md]
    L1[L1 manifest]
    L15[L1.5 skill catalog]
    R0[R0 role card]
    L2[L2 GUIDE.md]
  end
  subgraph runtime["Per turn (not in system string)"]
    USER[user / history]
    TOOLS[tool schemas at invoke]
    SKILL[skill body on invoke]
  end
  L0 --> L1 --> L15 --> R0 --> L2
  USER --> MODEL[model]
  L2 --> MODEL
  TOOLS --> MODEL
  SKILL --> MODEL
```

**What the prompt stack does *not* replace**

| Layer | Scope |
|-------|--------|
| **Tool JSON schemas** | Attached when tools are offered or called — do not duplicate in `GUIDE.md` |
| **Policy execution** | `evaluateShellPolicy`, MCP policy, workspace containment — see [nhr-sandbox.md](./nhr-sandbox.md) for bash spawn |
| **Handoff transcripts** | Workers do not see the parent chat; they get a delegation user message + fresh system stack |

---

## 2. Layers

`assemblePrompt` concatenates these in fixed order (L0 → L1 → L1.5 → R0 → L2). When instructions conflict, **precedence** is the reverse for prose: user message and CLI flags beat manifest → skill catalog → role card → `GUIDE.md` → kernel; harness enforcement always beats repo-authored text.

| Layer | What it is | Main content |
|-------|------------|--------------|
| **L0 — Harness kernel** | Shipped product rules (`src/prompts/kernel.md`), same every workspace | Tool culture (prefer tools over guessing, `ask_user`, workspace containment); **instruction precedence**; what belongs in `GUIDE.md` vs skills vs MCP; **untrusted** guide and skill bodies |
| **L1 — Runtime manifest** | Generated facts for this run (`<!-- nhr-runtime-manifest -->`) | Profile, workspace root, REPL vs one-shot, `--trust`, bash policy and sandbox posture, bash/MCP availability, skills on/off, REPL vs one-shot approval policy; orchestrator/worker lines when delegating |
| **L1.5 — Skill catalog** | Optional metadata index (`<!-- nhr-skill-catalog -->`) | Per-skill name, scope, description, and flags such as explicit-only or profile-min — **no** `SKILL.md` bodies |
| **R0 — Role card** | Shipped persona (`src/prompts/roles/<id>.md`, `<!-- nhr-role-card -->`) | Session heuristics for the active role (e.g. default coding worker, orchestrator delegation, read-only reviewer/explorer) |
| **L2 — Project guide** | Optional workspace `GUIDE.md` (max 32 KiB, delimited) | Team repo conventions: style, layout, how to test/lint — not tool APIs, manifest facts, or harness policy |

Outside the system string: **tool schemas** at invoke time, **conversation history**, **skill bodies** after `/name` or `skill_read`, and the worker **delegation user message** on `delegate_task`.

---

## 3. Implementation

### `assemblePrompt` (`src/prompt/assemble.ts`)

Entry point: **`assemblePrompt(opts) → PromptBundle`** `{ system, promptVersion, roleId }`.

```mermaid
flowchart TD
  START([assemblePrompt]) --> KERNEL[read kernel.md cache]
  KERNEL --> MAN[formatManifestSection]
  MAN --> SK{skills enabled?}
  SK -->|yes, non-empty| CAT[formatSkillCatalogPromptSection]
  SK -->|no / empty| ROLE
  CAT --> ROLE[formatRoleCardSection roleId]
  ROLE --> GD{guide.body?}
  GD -->|yes| GUIDE[formatProjectGuideSection]
  GD -->|no| JOIN
  GUIDE --> JOIN[join parts]
  JOIN --> DONE([PromptBundle])
```

**Caching:** `kernel.md` and each role card are read once per process (`kernelCache`, `roleCardCache`). Shipped files live under `src/prompts/` (`shippedPromptRoot`).

**Role selection:** `roleSpec(roleId)` validates ids. Top-level CLI uses `orchestratorRoleIdForMode`: `orchestrator` → `orchestrator` card, else `default`. Workers use `delegation.role_id` from the handoff packet.

### L1.5 skill catalog (`src/skills/prompt-catalog.ts`)

- Delimiter: `<!-- nhr-skill-catalog -->`
- One bullet per skill: name, scope, optional `explicit-only` / `profile-min`, description
- Omitted when catalog empty or `--no-skills`

### L2 project guide (`src/guide.ts`)

- File: `<workspace>/GUIDE.md`, max **32 KiB** UTF-8 (truncation warns on stderr)
- Wrapped with `<!-- nhr-project-guide -->` … `<!-- /nhr-project-guide -->`
- Loader: `loadProjectGuide(workspace)` in `main.ts` before assembly

### Multi-agent: system stack + user packet

Orchestrator session (`--mode orchestrator`, non-`read-only` parent profile):

1. Parent `assemblePrompt` with `agentMode: "orchestrator"`, `roleId: "orchestrator"`.
2. `delegate_task` runs `runDelegatedWorker` → nested `assemblePrompt` with `agentMode: "worker"`, chosen `roleId`, `scopePaths`, `delegationTaskId`.
3. Worker **user** message is `formatWorkerUserMessage(delegation)` — goal, constraints, scope — not the parent transcript.
4. Worker ends with `submit_handoff_result` (`HandoffResultPacket`); orchestrator only sees structured result.

```text
  Parent:  system = full stack (orchestrator card)
           messages = REPL history

  Worker:  system = full stack (e.g. reviewer card + worker manifest lines)
           messages = [ delegation user packet only ]
```

### Delimiters (machine- and doctor-friendly)

| Marker | Section |
|--------|---------|
| `<!-- nhr-runtime-manifest -->` | L1 |
| `<!-- nhr-skill-catalog -->` | L1.5 |
| `<!-- nhr-role-card -->` | R0 |
| `<!-- nhr-project-guide -->` | L2 body start |

Shipped **doctor** skill can parse the manifest block from the live system prompt for support workflows.

---

**Source layout:** `src/prompt/assemble.ts`, `src/prompt/roles.ts`, `src/prompt/handoff.ts`, `src/prompts/kernel.md`, `src/prompts/roles/*.md`, `src/guide.ts`, `src/skills/prompt-catalog.ts`, wired from `src/main.ts` and `src/orchestrator/runtime.ts`.