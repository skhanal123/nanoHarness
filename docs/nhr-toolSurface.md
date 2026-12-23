# nanoHarness tool surface (`nhr-tools`)

How **nhr** exposes **built-in tools**, optional **MCP extensions**, and **orchestration** helpers to the model, then executes calls under **profile allowlists**, **workspace containment**, and **policy**. Behavior and wiring are described here; implementation lives under `src/tools/`, `src/mcp/`, and `src/agent/`.

---

## 1. Motivation

| Situation | Harness goal |
|-----------|----------------|
| Models need filesystem and search affordances without a shell | Ship **read/search/write** built-ins scoped to `--workspace` |
| CI and review flows must not mutate the repo | **`read-only`** profile hides mutating tools from the provider entirely |
| Full coding sessions need shell, with guardrails | **`full`** adds `bash`; shell policy and optional kernel sandbox sit underneath — see [nhr-sandbox.md](./nhr-sandbox.md) |
| Teams want extra capabilities (browser, APIs, proprietary CLIs) | **MCP stdio servers** adapt remote tools into the same agent loop with qualified names |
| Multi-agent flows need different ceilings per worker | **Orchestration tools** (`delegate_task`, `submit_handoff_result`) compose on top of the active profile — see [nhr-multiAgentOrchestrator.md](./nhr-multiAgentOrchestrator.md) |

**Product stance:** The tool surface is what the model *can invoke*. **Enforcement** happens before and during execution: profile gates what is **offered**, policy gates **shell/MCP/interactive** calls, and `resolvePath` jails built-in path arguments. Prompt text (kernel, manifest) **informs** the model but does not replace code — see [nhr-promptStack.md](./nhr-promptStack.md).

```mermaid
flowchart LR
  subgraph model["Model"]
    TC[tool calls]
  end
  subgraph surface["Tool surface"]
    PROF[profile allowlist]
    REG[buildToolset]
    BUILTIN[builtins]
    MCP[MCP adapters]
    ORCH[orchestration]
  end
  subgraph exec["Execution"]
    POL[policy gate]
    JAIL[workspace / skill jail]
    RUN[tool.execute]
  end
  TC --> REG
  PROF --> REG
  REG --> BUILTIN
  REG --> MCP
  REG --> ORCH
  TC --> POL
  POL -->|allow| RUN
  BUILTIN --> JAIL --> RUN
  MCP --> RUN
```

**What the tool surface does *not* replace**

| Layer | Scope |
|-------|--------|
| **Prompt kernel / manifest** | Tool culture and run facts — not JSON schemas |
| **Skills catalog** | Metadata in the system prompt; bodies load via `/name` or `skill_read` |
| **MCP server FS/network** | Separate child processes; not covered by built-in workspace jail |
| **Bash sandbox** | Filesystem confinement for shell only — [nhr-sandbox.md](./nhr-sandbox.md) |

---

## 2. Design

1. **Profiles are allowlists, not hints** — `toolsForProfile` builds the list passed to the provider. Tools omitted from a profile are **invisible** to the model for that run.
2. **One composed toolset per session** — `buildToolset` merges builtins, optional orchestration tools, and MCP extensions into a single list plus a `byQualifiedName` map for dispatch.
3. **Kinds drive policy** — Each tool has a `ToolKind` (`read`, `write`, `shell`, `search`, `interactive`). Shell and MCP evaluators use kinds; builtins get kinds from `src/tools/meta.ts`.
4. **Stable transcript names** — Built-ins use short names (`read`, `bash`). MCP tools use `mcp__<server>__<tool>` so collisions across servers cannot overwrite registry entries.
5. **Two containment models** — Built-in file tools resolve paths under `--workspace`. `skill_read` resolves under the named skill folder. MCP tools inherit whatever boundaries the server implements.

### Tool profiles

| Profile | Built-ins exposed | Typical use |
|---------|-------------------|-------------|
| **`read-only`** | `list`, `find`, `search`, `stat`, `wc`, `read`, `head`, `tail`, `skill_read`, `ask_user` | CI review, safe exploration |
| **`workspace`** | read-only set + `write`, `edit`, `mkdir` | Default editing without shell |
| **`full`** | All registered builtins (includes `bash`) | Local dev with optional sandbox |

| Flag | Effect on surface |
|------|-------------------|
| `--no-bash` | Removes `bash` from the tool list even when `--profile full` |
| `--no-mcp` | Skips MCP config load; surface is builtins (+ orchestration if applicable) only |
| `--no-skills` | Disables catalog and `skill_read` exposure (see CLI help) |

Under **`read-only`**, MCP adapters whose inferred kind is `write` or `shell` are **not registered**; read/search/interactive MCP tools may still appear (`src/mcp/host.ts`).

### Built-in catalog (summary)

| Kind | Tools |
|------|--------|
| **search** | `find`, `search` |
| **read** | `list`, `stat`, `wc`, `read`, `head`, `tail`, `skill_read` |
| **write** | `write`, `edit`, `mkdir` |
| **shell** | `bash` |
| **interactive** | `ask_user` |

Orchestration tools (when active) are also **interactive**: `delegate_task` (orchestrator parent), `submit_handoff_result` (nested worker).

---

## 3. Implementation

### Profile selection (`toolsForProfile`)

Entry point: `src/tools/profiles.ts`. Maps each `ToolProfile` to an ordered name list; validates every name exists in `toolsByName` at startup composition time.

### Toolset composition (`buildToolset`)

Entry point: `src/tools/registry.ts`.

```mermaid
flowchart TD
  START([buildToolset]) --> PROF[toolsForProfile]
  PROF --> NB{noBash?}
  NB -->|yes| STRIP[withoutBash]
  NB -->|no| MODE
  STRIP --> MODE{agentMode}
  MODE -->|orchestrator + canDelegate| DT[delegate_task]
  MODE -->|worker| SH[submit_handoff_result]
  MODE -->|single| MERGE
  DT --> MERGE[merge + registerBuiltin]
  SH --> MERGE
  MERGE --> EXT[MCP extensions assert source/qualifiedName]
  EXT --> DEDUPE[byQualifiedName unique keys]
  DEDUPE --> DONE([Toolset])
```

Extension tools must set `source: "mcp"`, `qualifiedName`, and `name === qualifiedName` matching `mcp__<server>__<tool>` (`src/tools/transcript-name.ts`).

### Workspace jail (`resolvePath`)

`src/tools/util.ts` keeps a process-wide workspace root (`setWorkspaceRoot` from CLI `--workspace`). Path-based built-ins call `resolvePath`, which normalizes under the root and throws `WorkspacePathError` on escape (symlinks are not followed for containment checks).

### Policy before execute (`runAgent`)

`src/agent/loop.ts` resolves the tool by qualified name, builds a `PolicyRequest` (kind, session mode, trust, MCP `openWorldHint`), then:

1. `defaultPolicyEvaluator` — delegation rules, `ask_user` one-shot guard, `evaluateShellPolicy` for `bash`, `evaluateMcpToolPolicy` for MCP, else allow.
2. `resolvePolicyDecision` — REPL prompts, one-shot **fail-closed** unless `--trust`.

Built-in read/write/search tools pass policy with **allow**; risk is concentrated in **shell**, **mutating/open-network MCP**, and **interactive** tools.

| Tool source | Policy highlights |
|-------------|-------------------|
| **bash** | Hard denials (`sudo`, `dd` to `/dev`, …); `auto` policy requires sandboxed spawn — [nhr-sandbox.md](./nhr-sandbox.md) |
| **MCP** | `openWorldHint` → prompt; write/shell kinds → prompt; read/search/interactive → allow (subject to one-shot/trust) |
| **ask_user** | Denied in one-shot without `--trust` |
| **delegate_task** | Denied in one-shot; REPL orchestrator only |

MCP kinds are inferred in `src/mcp/kind.ts` from annotations (read-only / destructive / open-world hints) with a conservative default of **write** when hints are absent.

### Skills as tools

`skill_read` is a built-in **read** tool that loads files from `.nano/skills/` (and user/shipped trees) with a **per-skill directory jail**. Explicit-only skills require a prior user `/name` invoke. Skill **bodies** are not part of the default tool list — only catalog metadata in the prompt stack.

---

**Source layout:** `src/tools/` (`profiles.ts`, `registry.ts`, `meta.ts`, `util.ts`, per-tool `*.ts`), `src/agent/loop.ts`, `src/agent/policy.ts`, `src/agent/bash-policy.ts`, `src/mcp/host.ts`, `src/mcp/policy.ts`, wired from `src/main.ts` and `src/orchestrator/runtime.ts`.