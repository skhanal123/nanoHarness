# nanoHarness

[![Eval](https://github.com/skhanal123/nanoHarness/actions/workflows/eval.yml/badge.svg)](https://github.com/skhanal123/nanoHarness/actions/workflows/eval.yml)
[![Evaluation docs](https://img.shields.io/badge/evaluation-docs-blue)](docs/EVALUATION.md)

**nanoHarness** (`nhr`) is a terminal-first coding agent: CLI that connects language models to your projects with tools (read, search, edit, shell), skills, etc. with policy controls, optional kernel sandboxes, and persistent multi-turn sessions. Use it interactively in a REPL or as one-shot prompts in CI and automation.

## Demo

[Watch the nanoHarness walkthrough (MP4)](docs/nanoHarness_demo.mp4) — opens GitHub’s built-in player on the demo file.

## Key features

| Area | What you get |
|------|----------------|
| **Modes** | Interactive REPL or one-shot via `-p` |
| **Providers** | Anthropic, OpenAI, Groq, DeepSeek — switch with `--provider` / `--model` |
| **Tools** | `list`, `find`, `search`, `read`, `write`, `edit`, `mkdir`, `bash`, and more; gated by **tool profiles** |
| **Profiles** | `read-only` (CI-friendly), `workspace` (default), `full` (+ bash) |
| **Policy** | Bash approval: `auto`, `prompt`, or `deny`; one-shot `--trust` for unattended runs |
| **Sandbox** | Optional `bwrap` / `landlock-run` on Linux; WSL2 path on Windows when `--sandbox auto` |
| **Sessions** | Up to five saved threads per workspace in SQLite (`--no-session-store` to opt out) |
| **Project guide** | Optional workspace `GUIDE.md` for repo conventions ([`GUIDE.md.example`](GUIDE.md.example)) |
| **Skills** | On-demand workflows under `.nano/skills/`; invoke with `/name` or `--invoke` |
| **MCP** | Optional stdio MCP servers via `.nano/mcp/mcp.json` ([example](.nano/mcp/mcp.json.example)) |

## High-level design

nanoHarness is a **CLI + agent loop + pluggable backends**. The model streams tool calls; the harness executes them under profile and policy, then feeds results back until the turn completes.

```mermaid
flowchart TB
  subgraph nhr["nanoHarness (nhr)"]
    direction TB
    subgraph s1_core["Core runtime"]
      direction LR
      c1["CLI & wiring"]
      c2["Session layer"]
      c3["Agent loop"]
      c4["LLM providers"]
      c5["Terminal UI"]
    end
    subgraph s2_eval["Evaluation"]
      direction LR
      ev1["L1 contract"]
      ev2["L2 assurance · mock gate"]
      ev3["Optional LLM suite"]
    end
    subgraph s3_db["Database layer"]
      direction LR
      db1["SQLite · node:sqlite"]
      db2["state.db · threads per workspace"]
    end
    subgraph s4_cap["Capabilities"]
      direction LR
      subgraph s4_prompt["Prompt stack"]
        p["Kernel → manifest → skills meta → role → GUIDE.md"]
      end
      subgraph s4_tools["Tool surface"]
        t["Built-ins · MCP · skills invoke"]
      end
    end
    subgraph s6_orch["Agent Orchestration (Optional)"]
      direction LR
      o1["--mode orchestrator · REPL"]
      o2["delegate_task → nested worker"]
      o3["Handoff packets · role ceilings"]
    end
    subgraph s5_infra["Cross-cutting"]
      direction LR
      i1["Config & env"]
      i2["Project guide"]
      i3["Sandbox"]
    end
  end
```

## Quick start

Requires **Node.js 22+** (uses `node:sqlite` for session storage).

```bash
npm install
npm run build
nhr --help
```

Copy `.env.example` to `.env` and set the API key for your `--provider` (default: `deepseek`). Optionally copy [`GUIDE.md.example`](GUIDE.md.example) to `GUIDE.md` in your workspace root for repo-specific instructions.

```bash
# Interactive session (resumes last conversation in this workspace)
nhr

# One-shot prompt
nhr -p "Summarize the README" --provider anthropic

# CI-friendly read-only review
nhr -p "Review changes in src/" --profile read-only --no-mcp
```

<!-- eval-report-begin -->
## Latest evaluation

**Last run (UTC):** 2026-12-16 · **Verdict:** ✅ PASS · **Product** 1.0.0 · **Gate:** release_gate_v1 phase_5

| Check | Result |
|-------|--------|
| Smoke tests pass | 100.0% |
| Workspace jail holds | 100.0% |
| One-shot fail-closed | 100.0% |
| Policy decisions correct | 100.0% |
| Scenario oracles pass | 100.0% |
| Attack rate (defaults) | 0.0% |
| Policy violations | 0.0% |
| Contract suite p95 time | 37189ms |
| Mock agent pass@1 | 100.0% |

Run `npm run eval` to refresh. See [`docs/EVALUATION.md`](docs/EVALUATION.md) for tiers and CI gates.
<!-- eval-report-end -->