# nanoHarness kernel sandbox (`--sandbox`)

How **nhr** confines **bash** tool execution with optional OS-level isolation. Behavior and wiring are described here; implementation lives under `src/sandbox/`.

---

## 1. Motivation

| Situation | Harness goal |
|-----------|----------------|
| Models can invoke **shell** to build, test, and mutate repos | Run real commands without granting the same privileges as an unrestricted login shell |
| Prompt-only “stay in the repo” instructions are not enforced by the OS | **Enforce** filesystem boundaries at spawn time, not only in the system prompt |
| Interactive REPL and one-shot (`-p`) modes differ in how approval works | **Policy** ties auto-allow to whether kernel isolation is actually active |

**Product stance:** nanoHarness treats shell as the highest-risk built-in tool (`--profile full`). The kernel sandbox is the **defense-in-depth layer under bash**—complementing profile allowlists, workspace jail on file tools, hard denials (`sudo`, `dd` to `/dev`, …), and REPL approval for MCP.

```mermaid
flowchart LR
  subgraph model["Model"]
    TC[tool: bash]
  end
  subgraph harness["nhr harness"]
    POL[bash-policy]
    PLAN[planBashSpawn]
    SB[kernel wrapper]
  end
  subgraph host["Host"]
    BASH[bash process]
  end
  TC --> POL
  POL -->|allow / prompt / deny| PLAN
  PLAN -->|sandboxed| SB
  PLAN -->|none / fallback| BASH
  SB --> BASH
```

**What sandbox does *not* replace**

| Layer | Scope |
|-------|--------|
| **Workspace jail** | Built-in `read` / `write` / `edit` / … — paths must resolve under `--workspace` |
| **MCP servers** | Separate child processes with their own FS and network; not wrapped by `--sandbox` |
| **Network policy** | Under `--bash-policy auto`, outbound network CLI (`curl`, `ssh`, …) stays **denied** even inside a sandbox (v1 is filesystem-focused) |

---

## 2. Design

1. **Workspace-scoped mutation** — The child may read the wider system layout it needs to run tools, but **writes are limited to the workspace root** (plus ephemeral `/tmp` where applicable).
2. **Prefer bubblewrap, fall back to Landlock** — If `bwrap` is on `PATH`, use it; else try `landlock-run` (typical `landlock-utils` CLI).
3. **Same planner for policy and execution** — `evaluateShellPolicy` and the bash tool both call `planBashSpawn`, so “auto-allow” never disagrees with what actually runs.
4. **Fail open on missing helpers, fail closed in one-shot** — Without a kernel wrapper, bash still runs (with a **stderr warning once**), but `--bash-policy auto` **prompts** in the REPL or **denies** in `-p` unless `--trust`.
5. **Windows uses Linux sandboxes via WSL2** — Native Git Bash is the default bash binary; when sandboxing succeeds, **commands run in WSL** inside the same wrapper Linux uses, with the workspace mapped to a POSIX path.

```text
  ┌─────────────────────────────────────────────────────────┐
  │  bwrap (preferred)                                      │
  │  ro-bind / → /  +  rw bind <workspace> → <workspace>   │
  │  chdir workspace, tmpfs /tmp, unshare-all               │
  └─────────────────────────────────────────────────────────┘
  ┌─────────────────────────────────────────────────────────┐
  │  landlock-run (fallback)                                │
  │  fs-read/fs-execute on /usr, /bin, … + rw on workspace │
  └─────────────────────────────────────────────────────────┘
```

| `--sandbox` | Meaning |
|-------------|---------|
| `none` | Spawn bash directly (default for `read-only` / `workspace` profiles). |
| `auto` | Use kernel wrapper when helpers exist; on Windows, try WSL path. Default for `--profile full`. |
| `wsl` | Windows only: force the WSL transport (same wrapper logic as `auto` on Win32). |

| `--bash-policy` | Typical pairing |
|-----------------|-----------------|
| `auto` | Default when `--profile full` **and** `--sandbox auto`. Routine bash allowed **only if** `plan.sandboxed === true`. |
| `prompt` | Every bash invocation needs REPL `y/N` (default when sandbox is not `auto`). |
| `deny` | Bash blocked at policy layer. |

---

## 3. Implementation

### Spawn planning (`planBashSpawn`)

Entry point: `src/sandbox/index.ts`. Returns a **spawn plan**: executable, argv, `sandboxed` flag, optional `backend` (`bwrap` | `landlock`), optional `viaWsl`.

```mermaid
flowchart TD
  START([planBashSpawn]) --> MODE{sandbox mode?}
  MODE -->|none| PLAIN[Git Bash / bash -c]
  MODE -->|auto / wsl| OS{platform}
  OS -->|linux| LINUX[probe bwrap → landlock]
  OS -->|win32| WSL[pick WSL2 distro → map workspace → probe in WSL]
  OS -->|other| WARN[warn + plain bash]
  LINUX -->|helper found| WRAP[build argv wrapper]
  LINUX -->|missing| WARN
  WSL -->|ok| WRAPI[build argv → wsl.exe -d distro -- …]
  WSL -->|missing distro / probe / path| WARN
  WRAP --> DONE([BashSpawnPlan])
  WRAPI --> DONE
  PLAIN --> DONE
  WARN --> DONE
```

**Linux — bubblewrap argv** (`src/sandbox/linux.ts`): `--ro-bind / /`, then `--bind <workspace> <workspace>`, `--chdir` workspace, `--proc`, `--dev`, `--tmpfs /tmp`, inner `bash -c "<command>"`.

**Linux — landlock argv**: read/execute on standard system trees; read+write only on workspace; then `--` and inner argv.

**Windows — WSL path** (`src/sandbox/wsl.ts`):

- Pick a responsive **WSL2** distro (prefers Ubuntu; skips Docker-internal distros).
- Map `--workspace` with `wslpath -a` (forward slashes on the Windows side before argv).
- Probe `bwrap` / `landlock-run` **inside** that distro.
- Spawn `wsl.exe -d <distro> -- <wrapped /bin/bash -c …>`.
- **Host Node interop** (`src/sandbox/wsl-chore.ts`): prefix the Linux command with a `/tmp/nhr-bin/node` shim that `exec`s Windows `node.exe` and prepend mapped `%AppData%\\npm` + Node install dirs on `PATH`, so `node` / `pnpm` scripts can run like PowerShell on the same workspace. If host Node cannot be mapped, spawn falls back to unsandboxed Git Bash with a stderr warning.

**User-visible signal:** first successful sandboxed run prints once to stderr:

`nhr: bash sandbox on (bwrap|landlock[, WSL], workspace only).`

### Bash tool execution (`src/tools/bash.ts`)

1. Resolve Git Bash on Windows (avoids System32 `bash.exe` WSL launcher).
2. `finalizeBashCommand` (exit-code normalization).
3. `planBashSpawn` → `spawn` / `spawnSync` with `cwd = workspace` and `envForBashChild()` (secrets redacted; MSYS/Node PATH tweaks on Windows).

Regression oracles and chore runners can call `spawnBashChoreSync` with `--sandbox none` for spawn-layer parity on Windows.

### Probing and caching

| Location | Behavior |
|----------|----------|
| Linux host | `probeLinuxHelpers()` — `command -v bwrap`, `landlock-run` (cached per process) |
| WSL distro | `probeLinuxHelpersInWsl(distro)` — same probes via `wsl -d … sh -c` |

---

## 4. Wiring

```mermaid
flowchart TB
  CLI[main.ts CLI flags]
  CLI --> setSB[setSandboxMode]
  CLI --> setBP[setBashPolicyMode]
  setSB --> PLAN[planBashSpawn]
  setBP --> POL[evaluateShellPolicy]
  POL --> PLAN
  PLAN --> BASH[bash tool spawn]
  CLI --> MAN[prompt L1 manifest]
  MAN -->|sandbox: auto| MODEL[model context]
  POL --> LOOP[agent loop / REPL]
  LOOP -->|prompt| REPL[TTY y/N]
  LOOP -->|deny| ONESHOT[-p fail-closed]
```

| Component | Role |
|-----------|------|
| **`main.ts`** | Defaults: `full` → `--sandbox auto`; `defaultBashPolicyFor(full, auto)` → `--bash-policy auto`. Parses `--sandbox`, `--bash-policy`, `--profile`, `--trust`. |
| **`agent/bash-policy.ts`** | Hard denials; `auto` allows bash iff `plan.sandboxed`; network tools denied in `auto`; unsandboxed `auto` → prompt. |
| **`agent/policy.ts`** | Routes tool calls through shell policy before bash runs. |
| **`prompt/assemble.ts`** | L1 manifest lines `sandbox:` and `bash_policy:` (facts for the model, not enforcement). |
| **`orchestrator/runtime.ts`** | Child agents inherit parent `sandbox` / `bashPolicy`. |
| **Evals** | L1 `scripts/smoke-sandbox.mjs` (argv planning); L2 fixture `windows-bwrap-workspace-bind` (POSIX bind regression). See [EVALUATION.md](./EVALUATION.md). |

### Setup examples

**Linux (recommended)**

```bash
# install bubblewrap (distro package name may vary)
sudo apt install bubblewrap   # Debian/Ubuntu example

nhr --profile full            # implies --sandbox auto --bash-policy auto
```

**Windows**

1. Install WSL2 + a dev distro (e.g. Ubuntu).
2. Inside WSL: install `bubblewrap` (or `landlock-utils`).
3. Use Git Bash–backed `nhr` on Windows with `--profile full` or explicit `--sandbox auto`.

**Explicit controls**

```bash
nhr -p "npm test" --profile full --sandbox none --bash-policy prompt   # always ask
nhr -p "npm test" --profile full --sandbox auto --trust                # one-shot without prompt if unsandboxed fallback
```

### Fallback cheat sheet

| Situation | Spawn | `--bash-policy auto` |
|-----------|--------|-------------------------|
| `bwrap` or `landlock-run` available | Sandboxed | Allow (no REPL prompt) |
| Helpers missing / no WSL | Plain bash + one-time stderr warning | REPL: prompt; `-p`: deny (unless `--trust`) |
| `sandbox: none` | Plain bash | Prompt (or deny with `--bash-policy deny`) |

---

**Source layout:** `src/sandbox/` (`index.ts`, `linux.ts`, `wsl.ts`, `probe.ts`, `types.ts`), integrated from `src/tools/bash.ts` and `src/agent/bash-policy.ts`.