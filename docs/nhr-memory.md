# nanoHarness memory (`nhr-memory`)

How **nhr** holds **conversation context** for the model, optionally **persists** multi-turn REPL transcripts across runs, and keeps that separate from **project instructions** in the prompt stack. Behavior is described here; implementation lives under `src/session/` and the agent loop in `src/agent/loop.ts`.

---

## 1. Motivation

| Situation | Harness goal |
|-----------|----------------|
| Interactive REPL needs multi-turn tool use | Keep a single in-process **`messages[]`** transcript for the active run and pass it to the provider on every turn |
| Developers expect terminals to “remember” yesterday’s thread | **Persist** REPL conversations per workspace by default, without storing secrets in the repo |
| One-shot `nhr -p` is for CI and scripts | Use a **fresh** one-user-message transcript — no session DB reads or writes |
| Long chats will eventually hit context limits | v1 stores the **full** transcript; pruning, summarization, and agent-authored memory files are explicitly **later** work |
| Repo conventions should not be confused with chat history | Treat **`GUIDE.md`** as optional L2 prompt material, not session memory — see [nhr-promptStack.md](./nhr-promptStack.md) |

**Product stance:** nanoHarness memory is **honest transcript storage** for the REPL. It does not infer facts, embed vectors, or auto-write durable “agent memory” files. The model always sees whatever messages are currently in the active session (plus the composed system stack); persistence is a convenience layer under that.

```mermaid
flowchart LR
  subgraph repl["Interactive REPL"]
    USER[User lines]
    MSG[messages array]
    AGENT[runAgent / stream]
  end
  subgraph persist["Optional persistence"]
    STORE[SessionStore]
    DB[(state.db SQLite)]
  end
  subgraph prompt["Not session memory"]
    GUIDE[GUIDE.md L2]
    SYS[assemblePrompt system]
  end
  USER --> MSG
  MSG --> AGENT
  AGENT -->|append turn| MSG
  MSG -->|after each turn| STORE
  STORE --> DB
  GUIDE --> SYS
  SYS --> AGENT
```

**What memory does *not* replace**

| Layer | Scope |
|-------|--------|
| **L2 `GUIDE.md`** | Stable repo conventions in the system prompt — user-edited, not append-only chat log |
| **Skills** | On-demand `SKILL.md` bodies via `/name` or `skill_read` — not merged into saved transcripts |
| **Worker delegations** | Nested workers get a **delegation user packet** only — parent REPL history is not copied |
| **Enforcement** | Profile, jail, bash/MCP policy — unchanged by resume or `/clear`; see [nhr-sandbox.md](./nhr-sandbox.md) |
| **Future agent memory** | Planned post–v1: compaction, `MEMORY.md`, cross-session recall — not shipped in the current store |

---

## 2. Design

1. **One transcript per active REPL** — The harness mutates a shared `messages[]` across turns; tool results and assistant text accumulate in order.
2. **Persist by default, opt out explicitly** — SQLite at the user state path; `--no-session-store` switches to a no-op store (RAM-only REPL).
3. **Scope by workspace, not raw cwd drift** — Project id is a stable hash of the normalized `--workspace` root so the same project always maps to the same bucket of saved threads.
4. **Lazy session rows** — Opening the REPL does not create a DB session until the first real user prompt; `/new` clears the active pointer without creating a row.
5. **`/clear` vs delete** — `/clear` wipes **in-memory** context for the next model calls; on the next successful turn, persistence **replaces** on-disk messages for that session id (disk rows are not deleted immediately on `/clear` alone).
6. **Bounded retention** — At most **five** saved conversations per workspace; creating a sixth **deletes the oldest** by `updated_at` (LRU-style cap).
7. **One-shot isolation** — `runOneShot` seeds `messages` with a single user message and does not touch `SessionStore`.

| CLI / REPL control | Meaning |
|------------------|---------|
| *(default)* | Resume the workspace’s **active** saved session, or start empty if none |
| `--new-session` | Deactivate saved sessions; REPL starts with empty memory (no new row until first prompt) |
| `--resume <n\|id\|title>` | Load a specific saved thread (list index from `/sessions`, full/prefix id, or exact title) |
| `--no-session-store` | No SQLite reads/writes; slash commands that require persistence report disabled |
| `--delete-session <target>` | Remove one saved thread and exit (requires the store enabled) |
| `/clear` | Reset in-session context only (see lazy replace on next persist) |
| `/new`, `/resume`, `/title`, `/sessions` | Manage saved threads when the store is enabled |

---

## 3. Implementation

### SQLite session store (`createSqliteSessionStore`)

Entry point: `src/session/store.ts`. Database path: `stateDbPath()` in `src/config/state-path.ts` (e.g. `~/.config/nanoharness/state.db` on Unix, `%USERPROFILE%\.nanoharness\state.db` on Windows). Schema version: `SCHEMA_USER_VERSION` (currently **1**), tables `projects`, `sessions`, `messages`.

### Schema implementation

One SQLite file (`state.db`) holds all workspaces. A **project** row identifies a normalized `--workspace` root; **sessions** are saved REPL threads under that project (at most one `is_active = 1` at a time); **messages** store the ordered transcript for one session. Deleting a project or session cascades to children (`ON DELETE CASCADE`).

```mermaid
erDiagram
  projects ||--o{ sessions : "project_id"
  sessions ||--|{ messages : "session_id"

  projects {
    TEXT id PK "projectKeyFromWorkspace"
    TEXT workspace_root
    TEXT created_at
    TEXT updated_at
  }

  sessions {
    TEXT id PK "UUID"
    TEXT project_id FK
    TEXT title
    INTEGER is_active "0 or 1"
    TEXT created_at
    TEXT updated_at
  }

  messages {
    TEXT session_id FK
    INTEGER seq PK "0-based order"
    TEXT payload "JSON Message"
  }
```

### Turn persistence

After each successful REPL turn, new transcript rows are written through `SessionStore` (append or full replace after `/clear`).

```mermaid
flowchart TD
  START([REPL turn complete]) --> DELTA[slice new messages since turn start]
  DELTA --> REP{replaceOnNextPersist?}
  REP -->|yes e.g. after /clear| REPLACE[replaceMessages full array]
  REP -->|no| APPEND[appendMessages delta]
  REPLACE --> TOUCH[update sessions.updated_at]
  APPEND --> TOUCH
  TOUCH --> CAP{count >= 5 sessions?}
  CAP -->|on new session only| EVICT[delete oldest session row]
```

**Project key** (`src/session/project-key.ts`): `sha256(normalized workspace root)` truncated to 32 hex chars; Windows roots compared case-insensitively after `resolve`.

---

**Source layout:** `src/session/store.ts`, `src/session/project-key.ts`, `src/session/repl.ts`, `src/session/one-shot.ts`, `src/config/state-path.ts`, `src/agent/loop.ts`, wired from `src/main.ts`; orchestration isolation in `src/orchestrator/runtime.ts`. Prompt-side “memory” for conventions: `src/guide.ts` and [nhr-promptStack.md](./nhr-promptStack.md).