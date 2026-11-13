# nanoHarness

**nanoHarness** (`nhr`) is a terminal-first coding agent: a small Node.js CLI that connects language models to workspace tools (read, search, edit files, optional shell) with policy controls, optional kernel sandboxes, and persistent multi-turn sessions.

Use it for interactive exploration in a REPL or scripted one-shot prompts in CI and automation.

## Quick start

Requires **Node.js 22+** (uses `node:sqlite` for session storage).

```bash
npm install
npm run build
nhr --help
```

Copy `.env.example` to `.env` or use the optional user env file (see `nhr --help`). Set the API key for your chosen `--provider` (default: `deepseek`).

Optional project instructions: copy `GUIDE.md.example` to `GUIDE.md` in your workspace root — contents are injected into the system prompt.

```bash
# Interactive session (resumes last conversation in this workspace)
nhr

# One-shot prompt
nhr -p "Summarize the README" --provider anthropic
```

## Features

| Area | What you get |
|------|----------------|
| **Modes** | Interactive REPL (TTY) or one-shot via `-p` |
| **Providers** | Anthropic (native or OpenAI-compat), OpenAI, Groq, DeepSeek — switch with `--provider` / `--model` |
| **Tools** | `list`, `find`, `search`, `read`, `write`, `edit`, `mkdir`, `bash`, and more; gated by **tool profiles** |
| **Profiles** | `read-only` (CI-friendly), `workspace` (default), `full` (+ bash) |
| **Policy** | Bash approval: `auto`, `prompt`, or `deny`; one-shot `--trust` for unattended runs |
| **Sandbox** | Optional `bwrap` / `landlock-run` on Linux; WSL2 path on Windows when `--sandbox auto` |
| **Sessions** | Up to five saved threads per workspace in SQLite (opt out with `--no-session-store`) |
| **Project guide** | Workspace `GUIDE.md` for team conventions and constraints |

## Architecture

At a high level, `nhr` parses CLI options, loads config and an optional project guide, chooses a **session mode** (REPL or one-shot), then runs a **turn loop**: stream from the model → execute tool calls → append results → repeat until the model stops calling tools.

```mermaid
flowchart TB
  subgraph CLI
    cli["cli.ts / main.ts"]
  end

  subgraph Session
    repl["REPL (repl.ts)"]
    oneshot["One-shot (one-shot.ts)"]
    store["Session store (SQLite)"]
  end

  subgraph Agent
    loop["Agent loop (loop.ts)"]
    policy["Policy + bash-policy"]
  end

  subgraph Providers
    anthropic["Anthropic SDK"]
    openai["OpenAI-compatible APIs"]
  end

  subgraph Tools
    files["File tools (read, write, edit, …)"]
    bash["bash tool"]
    sandbox["Sandbox (bwrap / landlock / WSL)"]
  end

  subgraph UI
    renderer["Terminal renderer + theme"]
  end

  cli --> repl
  cli --> oneshot
  repl --> store
  repl --> loop
  oneshot --> loop
  loop --> anthropic
  loop --> openai
  loop --> policy
  loop --> files
  loop --> bash
  bash --> sandbox
  loop --> renderer
```

### Source layout

| Path | Role |
|------|------|
| `src/cli.ts` | Node version gate, entry |
| `src/main.ts` | Argument parsing, wiring providers, profiles, sandbox, session store |
| `src/agent/` | Multi-turn loop, tool execution, policy |
| `src/providers/` | Model backends (streaming, tool-use) |
| `src/tools/` | Tool definitions and profile sets |
| `src/session/` | REPL, one-shot, SQLite persistence, slash commands |
| `src/sandbox/` | Linux and WSL sandbox spawn planning |
| `src/config/` | Env loading, state DB path, redaction |
| `src/ui/` | Colored/streaming terminal output |
| `scripts/` | Smoke and integration tests |

## Providers

| `--provider` | Default model (override with `--model`) | API key env |
|--------------|-------------------------------------------|-------------|
| `deepseek` (default) | `deepseek-v4-flash` | `DEEPSEEK_API_KEY` |
| `anthropic` | (SDK default) | `ANTHROPIC_API_KEY` |
| `anthropic-openai` | `claude-sonnet-5` | `ANTHROPIC_API_KEY` |
| `openai` | `gpt-5-mini` | `OPENAI_API_KEY` |
| `groq` | `qwen/qwen3.8-27b` | `GROQ_API_KEY` |

Shell and CI environment variables override values from `.env` or the optional user-wide env file (`%USERPROFILE%\.nanoharness.env` on Windows, `~/.config/nanoharness/env` elsewhere).

## Tool profiles and safety

- **`--profile read-only`** — lookup and read tools only; no writes or shell. Suited for untrusted prompts or CI review jobs.
- **`--profile workspace`** (default) — read/write/edit within `--workspace` (default: current working directory at startup).
- **`--profile full`** — includes `bash`. Pair with **`--sandbox auto`** and **`--bash-policy auto`** for routine commands without per-invocation prompts when a kernel sandbox is available.
- **`--no-bash`** — removes the bash tool even when profile is `full`.
- **`--trust`** — one-shot only: allows bash without approval (use only when you accept arbitrary shell execution).

REPL slash commands: `/help`, `/clear`, `/sessions`, `/resume`, `/new`, `/title`, `/exit` (or `/quit`). Ctrl+D also exits.

## Development

```bash
npm run dev          # tsx src/cli.ts (same as nhr during development)
npm test             # build + smoke tests (workspace, policy, sandbox, sessions, …)
npm run test:sandbox # sandbox smoke only
npm run test:sandbox:integration  # Linux / WSL integration (when available)
```

TypeScript compiles to `dist/` via `npm run build`. The published binary is `nhr` → `dist/cli.js`.

## Session database (interactive REPL)

Interactive `nhr` (without `-p`) **persists conversations by default**: up to **five saved threads per workspace** in a single SQLite file. Re-run `nhr` in the same workspace to resume the active conversation; use `--new-session`, `/new`, or `/resume` to switch threads.

**Opt out of disk writes:** `nhr --no-session-store` opens a RAM-only REPL (no reads or writes to `state.db`). Session slash commands such as `/sessions` and `/new` have no effect in that mode.

| Platform | Default path |
|----------|----------------|
| Windows | `%USERPROFILE%\.nanoharness\state.db` |
| macOS / Linux | `~/.config/nanoharness/state.db` |

- **Schema:** SQLite `PRAGMA user_version = 1` (tables: `projects`, `sessions`, `messages`). The canonical constant is `SCHEMA_USER_VERSION` in the session store source; `nhr` refuses to open a database with an unsupported version.
- **Backup:** Quit `nhr`, then copy `state.db` (and optional `state.db-wal` / `state.db-shm` if present while WAL mode is active).
- **Delete all local session data:** Remove the `state.db` file (and WAL sidecars). Transcripts are not written when you pass `--no-session-store`.
- **One-shot mode:** `nhr -p "…"` does not read or write this database.

### Session titles

New conversations use the placeholder title `New session` until your first message; that line becomes the title automatically (trimmed, max 72 characters). Use `/title <text>` in the REPL to rename the active conversation.

### Semver and schema upgrades

Patch and minor releases keep the same `user_version` when possible. A **breaking** session schema change will bump `user_version` and be called out in the release notes / changelog with migration or reset steps. Until migration tooling exists, back up or delete `state.db` before upgrading if the release notes say the schema changed.