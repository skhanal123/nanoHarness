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

Optional **repo-specific** instructions: copy `GUIDE.md.example` to `GUIDE.md` in your workspace root (32 KiB cap). See [Project guide vs harness prompts](#project-guide-vs-harness-prompts) below.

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
| **Project guide** | Optional workspace `GUIDE.md` — always-on repo conventions (not harness policy) |
| **Skills** | On-demand workflows under `.nano/skills/` (plus shipped and user layers); invoke with `/name` in the REPL |
| **MCP extensions** | Optional stdio MCP servers via `mcpServers` config (no proprietary plugin API) |

## Project guide vs harness prompts

`nhr` does not use `GUIDE.md` as the whole system prompt. It composes a **fixed stack** on every run (REPL and one-shot), then sends tool schemas separately when tools are offered.

| Layer | Source | Put what here |
|-------|--------|----------------|
| **L0 — Harness kernel** | Shipped with `nhr` (`src/prompts/kernel.md`) | Product behavior, tool culture, **instruction precedence**, note that `GUIDE.md` is untrusted for security. **Not editable from your repo.** |
| **L1 — Runtime manifest** | Generated from CLI flags | Terse facts: `--profile`, workspace root, REPL vs one-shot, `--trust`, bash policy, sandbox, MCP server names. Not a place for essays. |
| **L1.5 — Skill catalog** | Merged shipped, user, and project skills | **Metadata only** (name, scope, description). Full `SKILL.md` loads on `/name` or `skill_read`, not here. |
| **R0 — Default role card** | Shipped with `nhr` | General coding-worker heuristics (investigate with tools, respect one-shot fail-closed). |
| **L2 — Project guide** | `<workspace>/GUIDE.md` | **Always-on repo rules**: style, layout, test/lint commands, review norms, domain constraints. See `GUIDE.md.example`. |
| **Tool descriptions** | Built-in tools + MCP `tools/list` | How to call each tool — **do not** copy into `GUIDE.md`, skills, or the kernel. |

**Precedence (highest first):** current user message and explicit CLI flags → runtime manifest → skill catalog (metadata) → role card → `GUIDE.md` → harness kernel. Invoked skill bodies arrive as user messages and do not outrank the manifest. `GUIDE.md` and skill prose are user- or team-authored and **must not** override enforcement: profile tool allowlists, workspace jail, policy denials, sandbox posture, or one-shot fail-closed behavior unless you pass `--trust`.

## Skills vs GUIDE vs MCP

Use the right surface so you do not duplicate conventions in skills or treat markdown as if it registered tools.

| Surface | Put here | Do not use it for |
|---------|----------|-------------------|
| **`GUIDE.md`** | Standing repo conventions every run should remember (small; 32 KiB cap) | Slash workflows, MCP wiring, tool API reference, harness policy |
| **Skills** | On-demand playbooks: `<workspace>/.nano/skills/<name>/SKILL.md` (project wins over user over shipped on name clashes) | The same always-on rules as `GUIDE.md`; registering MCP; widening tools beyond your `--profile` |
| **MCP** | Executable extension tools via stdio servers in `.nano/mcp/mcp.json` (or user `mcp.json`) | Replacing real servers with prose in `GUIDE.md` or `SKILL.md` |

**Skills in practice:** `/skills` lists the catalog; `/<name> [args]` starts a workflow in the REPL; `nhr --invoke <name>` or a leading `/name` on `-p` for one-shot. Pass `--no-skills` to omit the catalog (CI-friendly). Skill markdown is **untrusted** for security — same class as `GUIDE.md`.

**MCP in practice:** see [Add capabilities (MCP)](#add-capabilities-mcp). Skill files and `GUIDE.md` do **not** spawn or register MCP servers.

## Skills (workflows)

Skills are **Agent Skills–compatible** workflow folders (`SKILL.md` plus optional references). They share the **`.nano/`** tree with team MCP config but serve a different role: **metadata in the system prompt**, bodies on **`/name`** or **`skill_read`**, not executable tools.

### Layer merge (name clashes)

| Layer | Path | Precedence on same skill name |
|-------|------|-------------------------------|
| **Shipped** | Package `capabilities/skills/<name>/` (in `dist/` after build) | Lowest |
| **User** | Windows: `%USERPROFILE%\.nanoharness\skills\` — macOS/Linux: `~/.config/nanoharness/skills/` | Middle |
| **Project** | `<workspace>/.nano/skills/<name>/` | **Highest** |

Override the user skills root with `NHR_USER_SKILLS_DIR`. Only **project** skills are scoped to `--workspace`; shipped and user layers follow every run. Invalid folders are skipped with a stderr warning (session still starts).

### Shipped skills (package defaults)

| Skill | `profile-min` | Invoke example |
|-------|---------------|----------------|
| **`explain`** | — | `/explain src/foo.ts` or `nhr --invoke explain -- src/foo.ts` |
| **`review`** | `read-only` | `/review` or `nhr -p "review PR scope" --invoke review -- src/` |
| **`debug`** | `read-only` | `/debug` or `nhr -p "trace ENOENT" --profile read-only --invoke debug -- src/cli.ts` |
| **`test`** | `full` | `/test` or `nhr --profile full --invoke test -- npm test` (denied on `read-only` / `workspace`) |
| **`create-skill`** | `workspace` | `/create-skill my-workflow` or `nhr --invoke create-skill -- my-workflow "short description"` |
| **`doctor`** | `read-only` | `/doctor` or `nhr --profile read-only --invoke doctor` |

Shipped bodies live under `src/capabilities/skills/` and are copied to `dist/` at build. Override any name with a user or project skill using the merge table above.

### Skills vs MCP (same repo, different surfaces)

| | **Skills** | **MCP** |
|---|------------|---------|
| **Purpose** | On-demand workflow prose | Runnable tools via stdio servers |
| **Config / layout** | `SKILL.md` trees under paths above | `mcp.json` under `.nano/mcp/` (see [MCP](#add-capabilities-mcp)) |
| **In the model loop** | L1.5 catalog (names only) + user message on invoke | `mcp__<server>__<tool>` adapters in the tool list |
| **Disable for CI** | `--no-skills` | `--no-mcp` |

**Instruction precedence** (prompt text): user message and CLI flags → runtime manifest → **skill catalog (metadata)** → role card → `GUIDE.md` → kernel. MCP does not change that order; it adds tools the manifest already summarizes.

| Flag | Behavior |
|------|----------|
| **`--no-skills`** | Empty catalog; no L1.5 section; `/skills` and skill invoke disabled; `skill_read` errors |
| **`--no-mcp`** | Built-in tools only; no MCP child processes |

**CI:** Example unattended review: `nhr -p "…" --profile read-only --no-mcp --no-skills`. Regression coverage: `npm run test:skills` (or full `npm test`).

**Future multi-agent orchestration:** v1 runs a single default worker (`src/prompts/roles/default.md`) on the shared role-neutral kernel. Delegation/result **handoff packet types** live in `src/prompt/handoff.ts` (contract only — no orchestrator loop yet) so workers can receive scoped tasks without full transcript replay.

## Add capabilities (MCP)

`nhr` does **not** load in-process plugins or a nanoHarness-specific SDK. To add tools, ship a normal **[Model Context Protocol](https://modelcontextprotocol.io/) stdio server** and point the CLI at it. The same server can be reused in Cursor, Claude Code, and other MCP hosts.

### Capability authors (build a server)

1. Implement an MCP server that speaks **stdio** (stdin/stdout JSON-RPC). The official walkthrough is the [MCP server quickstart](https://modelcontextprotocol.io/quickstart/server) (`@modelcontextprotocol/server` on Node 22+).
2. Expose **workflow-level tools** (coarse, task-shaped actions), not thin wrappers around every HTTP endpoint — fewer tools with clear descriptions behave better in the agent loop.
3. Set MCP **annotations** where they apply (`readOnlyHint`, `destructiveHint`, `openWorldHint`). `nhr` treats them as hints for policy and profiling; unknown tools default to conservative (mutating) behavior.
4. Publish or install your server like any CLI (npm package, Python module, binary). Users reference `command`, `args`, optional `env`, and optional `cwd` in config — same shape as Cursor/Claude `mcpServers`.
5. In-repo reference: [`fixtures/mcp-fixture-server.mjs`](fixtures/mcp-fixture-server.mjs) is a minimal Node stdio server used in smoke tests.

There is no need to fork nanoHarness or link against its codebase.

### Adopters (wire servers into `nhr`)

Copy [`.nano/mcp/mcp.json.example`](.nano/mcp/mcp.json.example) to `.nano/mcp/mcp.json` and adjust paths:

| Layer | Path |
|-------|------|
| **Team (committed)** | `<workspace>/.nano/mcp/mcp.json` (preferred) |
| **Team (legacy)** | `<workspace>/.mcp.json` |
| **User (personal)** | Windows: `%USERPROFILE%\.nanoharness\mcp.json` — macOS/Linux: `~/.config/nanoharness/mcp.json` |

**Merge rules:** both files may define `mcpServers`. When the same server **name** exists in project and user config, the **project** entry wins. Override the user path with `NHR_USER_MCP_CONFIG`.

On session start, `nhr` spawns each configured server, runs `tools/list`, and registers adapters. Tools are named `mcp__<server>__<tool>` in the model transcript and terminal output (for example `mcp__fixture__ping`). Child processes stop when you exit the REPL or the one-shot run finishes.

| Flag / profile | Behavior |
|--------------|----------|
| **`--no-mcp`** | Never load config or start MCP servers (built-ins only). |
| **`--profile read-only`** | Read/search-class MCP tools only; mutating MCP tools are not offered. |
| **`--profile full`** | Typical choice when you want MCP plus bash. |
| **One-shot (`-p`)** | High-risk MCP tools follow the same rules as bash: denied unless policy allows or you pass **`--trust`** (see `nhr --help`). |

**Trust boundary:** MCP servers are **separate OS processes**. They are not confined by the harness workspace root unless the server itself enforces that. Only enable servers you trust.

**Secrets:** MCP stdio children receive API keys from each server’s **`env`** block in `mcp.json` (not from gitignored `.env`). Do **not** commit live keys. Commit **`.nano/mcp/mcp.json.example`**; gitignore the real file (see below).

| File | In git? |
|------|--------|
| `.nano/mcp/mcp.json.example` | Yes — wiring and placeholders |
| `.nano/mcp/mcp.json` | **No** (gitignored) — copy the example and set `env` |
| Root legacy `.mcp.json` | **No** when used for secrets |

**CI:** With no local `mcp.json` and `--no-mcp`, one-shot runs see built-in tools only.

**This repo (Brave Search):** copy [`.nano/mcp/mcp.json.example`](.nano/mcp/mcp.json.example) → `.nano/mcp/mcp.json`, set `BRAVE_API_KEY` in `env`, then run `nhr` from the project root.

### Optional starters (web, GitHub, browser)

`nhr` has **no built-in** `web_fetch` or `web_search` tools. To match Cursor, Copilot, or Claude Code, add **third-party stdio MCP servers** (same config shape). Nothing starts until you copy entries into `mcpServers`.

[`.nano/mcp/mcp.json.example`](.nano/mcp/mcp.json.example) includes **`optionalMcpServers`** (documentation only — the harness loads **`mcpServers`**). Copy blocks you need into `mcpServers`, set secrets in gitignored `mcp.json`.

| Starter | Needs | Profile / policy notes |
|---------|--------|-------------------------|
| **`fetch`** (`uvx mcp-server-fetch`) | [uv](https://docs.astral.sh/uv/) or Python 3.11+ | Fetches URLs (network); often `read-only`-friendly; may **prompt** / need **`--trust`** in one-shot |
| **`brave-search`** (`@brave/brave-search-mcp-server`) | [Brave Search API key](https://brave.com/search/api/) | Web search; set `BRAVE_API_KEY` in `env` |
| **`github`** (`ghcr.io/github/github-mcp-server`) | Docker + [PAT](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) or see [GitHub MCP server](https://github.com/github/github-mcp-server) for OAuth/binary | Repo and API tools — treat as **high trust**; mutating tools need **`--profile full`** and REPL approval |
| **`playwright`** (`@playwright/mcp@latest`) | Node; browser download on first run | Browser automation — **`full`** profile; separate OS process with its own network access |

Patterns follow [GitHub Copilot MCP customization](https://docs.github.com/en/copilot/concepts/customizations/mcp). Commit team **wiring** in `.nano/mcp/mcp.json.example`; put API keys in a **gitignored** `mcp.json` `env` block or a user-level `mcp.json` (only when the project does not define the same server name).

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
| `src/mcp/` | MCP config, stdio host, qualified tool adapters |
| `src/skills/` | Skill catalog merge, invoke, `skill_read`, REPL `/name` |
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
npm test             # build + smoke tests (workspace, policy, sandbox, sessions, skills, …)
npm run test:skills  # skill catalog, merge, invoke, and --no-skills smoke only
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