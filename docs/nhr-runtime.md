# nanoHarness core runtime (`nhr-runtime`)

How **nhr** boots from the CLI, chooses **REPL vs one-shot** harness mode, streams model turns through a shared **agent loop**, and wires **providers**, **policy**, and **terminal UI**. Behavior and wiring are described here; implementation lives under `src/main.ts`, `src/agent/`, `src/session/`, `src/providers/`, and `src/ui/`.

---

## 1. Motivation

| Situation | Harness goal |
|-----------|----------------|
| One binary must serve interactive terminals and CI scripts | Same **agent loop** and tool stack; mode selects transcript shape and approval behavior |
| Provider APIs differ (Anthropic vs OpenAI-shaped endpoints) | Hide differences behind a small **`Provider.stream`** contract |
| Risky tools must not depend on model obedience | **Policy** runs in the loop before every `tool.execute`; one-shot **fail-closed** unless `--trust` |
| Users need visible progress (text, tools, errors) | **Agent events** drive a terminal renderer without coupling the loop to readline |
| Optional features (MCP, skills, orchestration) must compose cleanly | **Single bootstrap** in `main.ts` builds one session snapshot, then hands off to REPL or one-shot runners |

**Product stance:** The core runtime is the **orchestration spine** of nanoHarness—everything else (tool surface, sandbox, prompt stack, session persistence, delegation) plugs into this path. It does not redefine those layers; it **sequences** them once per process and keeps **session mode** (`repl` | `one-shot`) consistent from CLI flags through policy and manifest facts.

```mermaid
flowchart TB
  subgraph entry["Entry"]
    CLI[cli.ts Node gate]
    MAIN[main.ts bootstrap]
  end
  subgraph session["Session runners"]
    OS[runOneShot]
    REPL[runRepl]
  end
  subgraph core["Agent core"]
    LOOP[runAgent]
    POL[policy gate]
    PROV[provider.stream]
  end
  subgraph out["Output"]
    REN[AgentRenderer]
    TTY[stdout / readline]
  end
  CLI --> MAIN
  MAIN -->|"-p / --invoke"| OS
  MAIN -->|TTY stdin| REPL
  OS --> LOOP
  REPL --> LOOP
  LOOP --> PROV
  LOOP --> POL
  LOOP --> REN
  REN --> TTY
```

**What the core runtime does *not* replace**

| Layer | Scope |
|-------|--------|
| **Tool catalog & profiles** | What the model may call — [nhr-toolSurface.md](./nhr-toolSurface.md) |
| **Prompt composition** | Kernel, manifest, role, `GUIDE.md` — [nhr-promptStack.md](./nhr-promptStack.md) |
| **Transcript persistence** | SQLite sessions, `/resume`, caps — [nhr-memory.md](./nhr-memory.md) |
| **Kernel bash sandbox** | `planBashSpawn`, WSL transport — [nhr-sandbox.md](./nhr-sandbox.md) |
| **Nested workers** | `delegate_task` / handoff packets — [nhr-multiAgentOrchestrator.md](./nhr-multiAgentOrchestrator.md) |

---

## 2. Design

1. **Two harness modes, one loop** — `harnessMode` is `one-shot` when `-p` or `--invoke` is present; otherwise interactive **REPL** (requires TTY stdin). Both call `runAgent` with the same tools, system prompt, and `toolsByQualifiedName` map.
2. **Bootstrap before any user input** — Parse CLI, pin `--workspace`, open MCP (unless `--no-mcp`), `buildToolset`, set global sandbox/bash-policy modes, `assemblePrompt`, then construct `sessionOpts` shared by REPL and one-shot.
3. **Streaming-first turns** — Each turn consumes `provider.stream` until a full assistant message exists; tool calls run only when `stopReason === "toolUse"`.
4. **Policy is synchronous; approval is async** — Evaluators return `allow` | `deny` | `prompt`; `resolvePolicyDecision` maps `prompt` to REPL `y/N` or one-shot skip unless `--trust`.
5. **Events, not callbacks in providers** — `runAgent` emits `AgentEvent`s; `createAgentRenderer` subscribes for ANSI output. REPL adds readline for user lines and policy prompts on top.
6. **Process-global wiring for spawn layers** — Workspace root, sandbox mode, bash policy, skill runtime, and orchestrator parent context are set once from CLI so bash planning and nested workers see the same facts as the manifest.

### Harness mode vs agent mode

| Concept | Flag / signal | Meaning |
|---------|----------------|---------|
| **Harness mode** | `-p` / `--invoke` vs bare `nhr` | `one-shot` vs `repl` — drives policy fail-closed, `ask_user`, session store |
| **Agent mode** | `--mode single` \| `orchestrator` | Whether `delegate_task` is registered and orchestrator parent context is installed |
| **Session mode** (internal) | Passed to `runAgent` as `sessionMode` | Same values as harness mode; used by policy and prompts |

### Turn budget

Default **20** inner-loop turns per user message (`maxTurns` in `runAgent`). Exhausting the budget without a non–tool-use finish throws—this guards runaway tool loops in both REPL and one-shot.

---

## 3. Implementation

### Process entry (`cli.ts` → `main.ts`)

`cli.ts` enforces the Node version from `package.json` `engines`, suppresses the experimental SQLite warning shim, then dynamic-imports `main.ts`.

`main.ts` responsibilities:

1. **`loadEnv()`** — Shell/CI env highest; optional user env file and cwd `.env` fill gaps (`src/config/env.ts`).
2. **Early exits** — `--help`, `--version`, `--delete-session` (store only), invalid flag combinations.
3. **Workspace** — `setWorkspaceRoot` at startup (cwd), optional `--workspace` override.
4. **Provider** — `getProvider(--provider)`; default model from provider unless `--model`.
5. **MCP** — `openMcpSession`; shutdown in `finally` on exit.
6. **Tool surface** — `buildToolset` with profile, `noBash`, MCP extensions, `agentMode`, role id.
7. **Sandbox / bash policy** — Defaults: `full` → `--sandbox auto` and matching `defaultBashPolicyFor`; stored via `setSandboxMode` / `setBashPolicyMode`.
8. **Prompt** — `assemblePrompt` → `sessionOpts.system`.
9. **Branch** — `runOneShot` or `runRepl` with shared `sessionOpts` (`provider`, `model`, `tools`, `system`, `onEvent`, `trust`).

### Agent loop (`runAgent`)

Entry: `src/agent/loop.ts`.

```mermaid
flowchart TD
  START([runAgent]) --> RS[run_start event]
  RS --> TURN{turn <= maxTurns?}
  TURN -->|no| FAIL[throw max turns]
  TURN -->|yes| STREAM[provider.stream]
  STREAM --> ASST[assistant message]
  ASST --> PUSH[append assistant]
  ASST --> STOP{stopReason}
  STOP -->|not toolUse| END([return])
  STOP -->|toolUse| EACH[for each toolCall]
  EACH --> RESOLVE[resolveTool by qualified name]
  RESOLVE --> POLICY[defaultPolicyEvaluator]
  POLICY --> RESOLVE_POL[resolvePolicyDecision]
  RESOLVE_POL -->|skip| ERR[tool_result error]
  RESOLVE_POL -->|execute| EXEC[tool.execute]
  EXEC --> TR[append toolResult]
  TR --> HOOK{onToolExecuted stop?}
  HOOK -->|yes| END2([return early])
  HOOK -->|no| EACH
  EACH --> TURN
```

**Streaming nuance:** Text deltas are withheld until the harness knows whether the turn is tool-only (avoids printing a preamble that is immediately followed by tool use). Final non-tool turns flush any withheld text.

**Tool resolution:** Prefer `toolsByQualifiedName.get(call.name)`; fall back to matching `tool.name` or `toolTranscriptName(t)` for built-ins.

### Session runners

| Runner | File | Transcript | Policy prompts |
|--------|------|------------|----------------|
| **One-shot** | `src/session/one-shot.ts` | Single user message array | No REPL prompt; `--trust` unlocks would-prompt tools; optional TTY + readline for trusted `ask_user` |
| **REPL** | `src/session/repl.ts` | Mutable `messages[]` per line; optional `SessionStore` persist after turns | `createReplPolicyPrompt`; slash commands, skills `/name`, session chrome |

See [nhr-memory.md](./nhr-memory.md) for persistence semantics; the runtime only **calls** `runAgent` with the active `messages` reference.

### Providers (`src/providers/`)

All providers implement `Provider` from `src/types.ts`: **`stream({ messages, model, system, tools })`** yielding text deltas, tool-stream markers, and a final assistant message.

| `--provider` | Backend |
|--------------|---------|
| `anthropic` | Native Messages API (`anthropic.ts`) |
| `anthropic-openai`, `groq`, `openai`, `deepseek` | OpenAI-compatible chat completions (`openai-compat.ts`) |

API keys are required via documented env vars (`providerApiKeyEnv`); missing keys fail at startup with a clear error.

### Terminal UI (`src/ui/`)

`createAgentRenderer` maps `AgentEvent` types to labeled, colorized stdout:

- Assistant streaming text and turn headers
- Tool start/end with **redacted** results (`config/redact.ts`)
- Truncated tool output (`NHR_MAX_TOOL_RESULT_LINES`, default 20 lines)

REPL uses `renderer.userQuestionPrompt()` for the `You:` line; one-shot may run quieter (no multi-turn banner) but shares the same event handler.

### Module state touched at bootstrap

| Setter | Consumed by |
|--------|-------------|
| `setWorkspaceRoot` | Built-in path jail |
| `setSandboxMode` / `setBashPolicyMode` | `planBashSpawn`, `evaluateShellPolicy`, manifest |
| `setSkillRuntime` | `skill_read`, `/name` invoke |
| `setOrchestratorParentContext` | `delegate_task` nested runs |
| `setAskUserPrompt` | `ask_user` tool (REPL or trusted one-shot TTY) |

---

## 4. Wiring

```mermaid
flowchart TB
  FLAGS[CLI flags]
  FLAGS --> WS[workspace + env]
  FLAGS --> MCP[openMcpSession]
  FLAGS --> TS[buildToolset]
  FLAGS --> SB[sandbox / bash-policy globals]
  FLAGS --> AP[assemblePrompt]
  WS --> TS
  MCP --> TS
  AP --> SYS[system string]
  TS --> TOOLS[tools + byQualifiedName]
  SYS --> RUNNERS[runOneShot / runRepl]
  TOOLS --> RUNNERS
  SB --> LOOP[runAgent policy + bash spawn]
  RUNNERS --> LOOP
  LOOP --> REN[renderer.onEvent]
  FLAGS --> TRUST[--trust one-shot only]
  TRUST --> LOOP
```

| Component | Role |
|-----------|------|
| **`main.ts`** | Sole composition root: validates flags, builds `sessionOpts`, lifecycle for MCP shutdown |
| **`agent/loop.ts`** | Model ↔ tool bridge; policy before execute; max turn guard |
| **`agent/policy.ts`** | Routes shell, MCP, `ask_user`, delegation to specialized evaluators |
| **`session/repl.ts` / `one-shot.ts`** | User I/O and transcript shape; invoke `runAgent` per user turn |
| **`mcp/session.ts`** | Config load + stdio host; extensions merged in `buildToolset` |
| **`prompt/assemble.ts`** | L0–L2 system string + L1 manifest facts for this bootstrap |
| **`orchestrator/runtime.ts`** | Parent context for `--mode orchestrator` only |

### Run examples

**Interactive default**

```bash
nhr
# Resumes active saved session (if store enabled), streams tools under workspace profile
```

**One-shot CI**

```bash
nhr -p "List top-level files" --profile read-only --no-mcp
# Fresh transcript; mutating tools not offered; no REPL approval hangs
```

**Full dev with unattended one-shot** (trust boundary explicit)

```bash
nhr -p "npm test" --profile full --trust
# Allows bash/MCP paths that would prompt in REPL; still subject to profile and jail
```

### Mode cheat sheet

| Tool / situation | REPL | One-shot (`-p`) |
|------------------|------|------------------|
| Bash when policy says `prompt` | `y/N` | Denied (tool error) unless `--trust` |
| Mutating / open-network MCP | `y/N` | Denied unless `--trust` |
| `ask_user` | Interactive questionnaire | Denied unless `--trust` + TTY |
| `delegate_task` | Allowed in `--mode orchestrator` | **Denied** |
| Session SQLite | Read/write after turns | Not used |

---

**Source layout:** `src/cli.ts`, `src/main.ts`, `src/agent/loop.ts`, `src/agent/policy.ts`, `src/session/repl.ts`, `src/session/one-shot.ts`, `src/providers/`, `src/ui/renderer.ts`, `src/mcp/session.ts`, `src/config/env.ts`; cross-cutting globals in `src/sandbox/`, `src/agent/bash-policy.ts`, `src/skills/runtime.ts`, `src/orchestrator/runtime.ts`.