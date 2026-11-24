---
name: doctor
description: Read-only harness health report — profile, sandbox, MCP, Node engines, and API key names (never values).
profile-min: read-only
argument-hint: "[optional focus, e.g. mcp or providers]"
---
# Doctor

Focus: **$ARGUMENTS** (if empty, run the full checklist below).

Stay **read-only**: use **`read`**, **`stat`**, **`list`**, and **`search`** only. Do **not** edit files, read **`.env`** contents, or run **`bash`** in this workflow (even on **`full`** — user-facing diagnostics only).

## Process

1. **Runtime manifest** — From the system prompt block `<!-- nhr-runtime-manifest -->`, extract and echo:
   - `profile`, `mode`, `trust`, `bash_policy`, `sandbox`, `bash_tool`, `mcp` / MCP server names, `skills` line, and one-shot vs REPL policy hints.
2. **Node runtime** — **`read`** workspace `package.json` (if present) and report `engines.node`. Note that **`nhr` requires Node 22+**; suggest the user run `node --version` locally if versions may differ (do not invoke shell here).
3. **Environment (names only)** — **`read`** `.env.example` in the workspace (or the package `.env.example` if this is the nanoHarness tree) and list variable **names** intended for providers (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, etc.). **`stat`** `.env` or user env file paths only to say present/missing — **never** print secret values or quote `.env` file bodies.
4. **MCP** — From the manifest: list connected server **names** or note `--no-mcp` / no config. **`stat`** `.nano/mcp/mcp.json` vs **`mcp.json.example`** under `.nano/mcp/` (live file may be gitignored; secrets belong in local `env`, never in reports).
5. **Sandbox posture** — Summarize manifest `sandbox:` and how it interacts with `bash_policy` (see README: `auto` / `none` / `wsl`). State whether kernel sandbox tools are likely available from OS context if the user mentioned OS; no live probe without bash.
6. **Skills** — Catalog size from manifest; mention `--no-skills` if disabled.

## Output format

Use this structure:

### Runtime manifest
Bullet facts copied from the manifest (profile, mode, trust, sandbox, bash, MCP servers, skills).

### Node & engines
`engines.node` from `package.json` if any; Node 22+ requirement for `nhr`; local `node --version` left to the user.

### Environment (names only)
Table or list: variable name | documented in `.env.example` | hint whether user should set (yes/no) — **no values**.

### MCP
Connected server names or “none”; config path present/missing.

### Sandbox
Current mode and what it implies for bash approval.

### Suggested fixes
Short, ordered next steps (missing API key name, enable MCP config, raise profile, install Node 22+, etc.).

If everything looks consistent, say so explicitly.