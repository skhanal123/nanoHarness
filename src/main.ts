import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadEnv, userEnvFileHint } from "./config/env.ts";
import { getProvider, providerIds } from "./providers/index.ts";
import type { Message, Provider } from "./types.ts";
import {
  DEFAULT_TOOL_PROFILE,
  isToolProfile,
  PROFILE_NAMES,
} from "./tools/profiles.ts";
import { buildToolset } from "./tools/registry.ts";
import { openMcpSession } from "./mcp/session.ts";
import { projectMcpConfigHint, userMcpConfigPathHint } from "./mcp/paths.ts";
import { projectSkillsDirHint, userSkillsDirHint } from "./skills/paths.ts";
import { defaultBashPolicyFor, setBashPolicyMode, type BashPolicyMode } from "./agent/bash-policy.ts";
import { setSandboxMode, type SandboxMode } from "./sandbox/index.ts";
import { setWorkspaceRoot } from "./tools/util.ts";
import { createAgentRenderer } from "./ui/renderer.ts";
import { shouldUseColor } from "./ui/theme.ts";
import { printReplStartupBanner } from "./ui/banner.ts";
import { stateDbPathHint } from "./config/state-path.ts";
import { getWorkspaceRoot } from "./tools/util.ts";
import { runOneShot } from "./session/one-shot.ts";
import { runRepl } from "./session/repl.ts";
import { createReplAskUserPrompt } from "./session/ask-user-prompt.ts";
import { setAskUserPrompt } from "./tools/ask-user-runtime.ts";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import {
  createNoopSessionStore,
  createSqliteSessionStore,
  SCHEMA_USER_VERSION,
  type SessionStore,
} from "./session/store.ts";
import { loadProjectGuide } from "./guide.ts";
import { loadSkillCatalog } from "./skills/catalog.ts";
import { resolveOneShotUserPrompt } from "./skills/one-shot-prompt.ts";
import { setSkillRuntime, beginUserTurnSkills, endUserTurnSkills } from "./skills/runtime.ts";
import { assemblePrompt } from "./prompt/assemble.ts";
import {
  assertOrchestratorCompatible,
  isAgentMode,
  orchestratorRoleIdForMode,
} from "./orchestrator/roles.ts";
import { setOrchestratorParentContext } from "./orchestrator/runtime.ts";
import { getBashPolicyMode } from "./agent/bash-policy.ts";
import { getSandboxMode } from "./sandbox/index.ts";

// Shell/CI env wins; optional user file and cwd `.env` fill gaps.
loadEnv();

// Pin workspace root at startup; --workspace is applied after arg parse below.
setWorkspaceRoot(process.cwd());

const pkgVersion = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;

function printHelp(): void {
  const names = providerIds().join(", ");
  console.log(`nanoHarness — terminal agent CLI

Usage:
  nhr                          Interactive session (TTY stdin)
  nhr -p "your prompt" [--provider <name>] [--model <model>]

Options:
  -p, --prompt     User prompt (one-shot mode; omit for interactive REPL). A leading /name expands a skill body.
  --invoke <name>  One-shot: run a skill by name; optional args after -- (e.g. nhr --invoke explain -- src/foo)
  --provider       Model provider (default: deepseek). One of: ${names}
  --model          Override the provider default model
  --no-color       Plain output (no ANSI styling)
  --profile        Tool profile: ${PROFILE_NAMES.join(", ")} (default: ${DEFAULT_TOOL_PROFILE})
  --no-bash        Never expose the bash tool (even with --profile full)
  --workspace      Workspace root for file tools (default: current working directory at startup)
  --trust          One-shot only: allow tools that would prompt in the REPL (bash, mutating/open-network MCP)
  --sandbox        Shell confinement: auto (default with --profile full), none, or wsl (Windows: force WSL path)
  --bash-policy    Bash approval: auto (default with --profile full and --sandbox auto), prompt (always ask), or deny
  --new-session    Interactive: start a fresh saved conversation instead of resuming the active one
  --resume <id|n>  Interactive: open a saved conversation by list index (with /sessions) or session id
  --delete-session <id|n|title>  Delete a saved conversation (list index, id, or title); exits without REPL
  --no-session-store  Opt out of saving conversations (RAM-only REPL; persistence is on by default)
  --no-mcp         Do not load user or workspace MCP config or start MCP servers
  --no-skills      Do not load the skill catalog (shipped, user, or project skills; disables /skills and invoke)
  --mode           Agent orchestration mode: single (default) or orchestrator (REPL: delegate_task + role cards)
  -h, --help       Show this message
  --version        Print version number

MCP extensions (stdio):
  No nanoHarness-specific plugin API — ship a standard MCP stdio server and list it under mcpServers.
  Config (Cursor/Claude-compatible JSON): copy .nano/mcp/mcp.json.example (or see README).
    User:  ${userMcpConfigPathHint()}
    Team:  <workspace>/${projectMcpConfigHint()} (preferred) or legacy <workspace>/.mcp.json
  Project server names override the same name in the user file. Transport is stdio only in v1.
  Tools appear to the model as mcp__<server>__<tool> (e.g. mcp__github__search_issues).
  MCP servers run as separate child processes with their own filesystem and network access;
  the workspace jail applies to built-in file tools, not to extension servers.
  Authors: https://modelcontextprotocol.io/quickstart/server — see README “Add capabilities (MCP)”.

Skills (workflows):
  Agent Skills folders (SKILL.md + optional files); merged catalog is L1.5 metadata in the system prompt.
    Shipped: package capabilities/skills/ (lowest precedence on name clash)
    User:    ${userSkillsDirHint()}
    Project: <workspace>/${projectSkillsDirHint()} (highest; shares .nano/ with team MCP config)
  Name clash: project beats user beats shipped. Override user root with NHR_USER_SKILLS_DIR.
  --no-skills  Skip catalog load; disables /skills, /<name>, --invoke, -p "/name", and skill_read.
  Tests: scripts/smoke-skills.mjs (npm run test:skills). See README “Skills (workflows)”.

Profiles:
  read-only        Lookup and read tools only (no write, edit, mkdir, bash) — suited for CI
  workspace        File tools without bash
  full             All tools including bash

Prompt layers (fixed order in the composed system prompt; REPL and one-shot):
  L0 Harness kernel   Shipped with nhr — product identity, tool culture, precedence, untrusted-guide rules
                      (not overridable from the workspace; see package prompts/kernel.md).
  L1 Runtime manifest Generated from this run’s CLI flags — profile, workspace path, mode, --trust,
                      bash-policy, sandbox, bash/MCP availability (facts, not essays).
  L1.5 Skill catalog  Metadata only (name, scope, description) when skills are enabled — no SKILL.md bodies.
  R0 Default role card Shipped worker heuristics (investigate before editing, one-shot fail-closed).
  L2 Project guide    Optional <workspace>/GUIDE.md — repo-specific conventions only (max 32 KiB;
                      copy GUIDE.md.example). Does not override jail, profiles, or policy.
  Tool descriptions   On each built-in or MCP tool at invoke time — do not duplicate in GUIDE.md.
  Precedence: your message and CLI flags beat manifest → skill catalog (metadata) → role card → GUIDE.md → kernel;
  harness enforcement (profile allowlists, workspace jail, denials) always wins over GUIDE.md and skill prose.

What belongs where (GUIDE vs skills vs MCP):
  GUIDE.md              Always-on repo conventions (style, layout, test commands) — small L2 block.
  Skills                On-demand workflows in .nano/skills/<name>/SKILL.md (and user/shipped trees);
                        system prompt carries metadata only; /name or skill_read loads the body.
  MCP (mcp.json)        Real tools via stdio servers — not registered by skill or GUIDE markdown.

Interactive session:
  Run nhr in a terminal (TTY stdin) for multi-turn chat; use -p for one-shot scripts/CI.
  Conversations persist by default (resume on next run in the same workspace). Pass --no-session-store
  for a RAM-only REPL that does not read or write conversation history on disk.
  Commands: /help, /skills, /<skill-name> [args] (workflows), /clear (reset context), /sessions, /resume,
  /new, /title (rename thread), /exit or /quit; Ctrl+D also exits.
  Up to five conversations per workspace at ${stateDbPathHint()} (SQLite PRAGMA user_version ${SCHEMA_USER_VERSION}).
  Creating a sixth conversation removes the oldest saved thread (by last updated). See README.md for backup and upgrades.
  With --bash-policy auto and an active kernel sandbox, routine bash runs without a per-command y/N prompt.
  With --bash-policy prompt, each bash invocation asks for approval (y/N) before it runs.
  Mutating and open-network MCP tools always ask for approval (y/N) in the REPL.
  With --sandbox auto, bash uses bwrap or landlock-run on Linux, or the same wrappers inside WSL2 on Windows.
  If WSL or sandbox helpers are missing, bash falls back to an approval prompt (auto) or deny in one-shot unless --trust.

One-shot and policy:
  In -p mode, tools that would prompt in the REPL (bash when not auto-allowed, mutating MCP, open-network MCP)
  are denied without hanging for input — same fail-closed contract as shell. ask_user is denied in one-shot unless --trust.
  Pass --trust only if you intentionally allow those tools in CI or scripts without a human prompt.

Environment:
  Precedence: shell/CI (highest), then optional user file (${userEnvFileHint()}),
  then ./.env in the current working directory. User file is optional so you do not
  need to export keys in every new terminal. Variable names: see .env.example.
  Colors: disabled when NO_COLOR is set or with --no-color; FORCE_COLOR can enable
  ANSI when stdout is not a TTY.

Examples:
  nhr
  nhr -p "list files in src"
  nhr -p "summarize README.md" --provider anthropic
  nhr --invoke explain -- src/main.ts
  nhr -p "/explain src/main.ts"
`);
}

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    help: { type: "boolean", short: "h" },
    version: { type: "boolean" },
    prompt: { type: "string", short: "p" },
    provider: { type: "string", default: "deepseek" },
    model: { type: "string" },
    "no-color": { type: "boolean", default: false },
    profile: { type: "string", default: DEFAULT_TOOL_PROFILE },
    "no-bash": { type: "boolean", default: false },
    workspace: { type: "string" },
    trust: { type: "boolean", default: false },
    sandbox: { type: "string" },
    "bash-policy": { type: "string" },
    "new-session": { type: "boolean", default: false },
    resume: { type: "string" },
    "delete-session": { type: "string" },
    "no-session-store": { type: "boolean", default: false },
    "no-mcp": { type: "boolean", default: false },
    "no-skills": { type: "boolean", default: false },
    mode: { type: "string", default: "single" },
    invoke: { type: "string" },
  },
  allowPositionals: true,
  strict: true,
});

if (values.help) {
  printHelp();
  process.exit(0);
}

if (values.version) {
  console.log(pkgVersion);
  process.exit(0);
}

if (positionals.length > 0 && !values.invoke) {
  console.error(`nhr: unexpected arguments: ${positionals.join(" ")}
Use --invoke <name> [--] [args…] for one-shot skill runs, or nhr --help.`);
  process.exit(1);
}

if (values.workspace) {
  try {
    setWorkspaceRoot(values.workspace);
  } catch (e) {
    console.error(`nhr: invalid --workspace: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}

const workspace = getWorkspaceRoot();

if (values["delete-session"] !== undefined) {
  const target = values["delete-session"].trim();
  if (!target) {
    console.error(
      "nhr: --delete-session requires a list index, session id, or title",
    );
    process.exit(1);
  }
  if (values.prompt || values.invoke) {
    console.error("nhr: --delete-session cannot be used with one-shot mode");
    process.exit(1);
  }
  if (values.resume || values["new-session"]) {
    console.error(
      "nhr: --delete-session cannot be used with --resume or --new-session",
    );
    process.exit(1);
  }
  if (values["no-session-store"]) {
    console.error(
      "nhr: --delete-session requires the session store (omit --no-session-store)",
    );
    process.exit(1);
  }
  let deleteStore: SessionStore;
  try {
    deleteStore = createSqliteSessionStore();
  } catch (e) {
    console.error(
      `nhr: session store: ${e instanceof Error ? e.message : String(e)}`,
    );
    process.exit(1);
  }
  const removed = deleteStore.deleteSession(workspace, target);
  deleteStore.close();
  if (!removed) {
    console.error(`nhr: no saved session matches "${target}"`);
    process.exit(1);
  }
  console.log(
    `Deleted "${removed.title}" (${removed.id.slice(0, 8)}).`,
  );
  process.exit(0);
}

const oneShotRequested = Boolean(values.prompt || values.invoke);

if (values.trust && !oneShotRequested) {
  console.error(`nhr: --trust applies only to one-shot mode (use -p "…" or --invoke).
Run nhr --help for details.`);
  process.exit(1);
}

if (!oneShotRequested && !process.stdin.isTTY) {
  console.error(`nhr: no prompt and stdin is not interactive. Use: nhr -p "your task"
Or run nhr in a terminal without piping stdin for an interactive session.
Run nhr --help for options.`);
  process.exit(1);
}

const profileArg = values.profile ?? DEFAULT_TOOL_PROFILE;
if (!isToolProfile(profileArg)) {
  console.error(`nhr: unknown --profile "${profileArg}". Choose one of: ${PROFILE_NAMES.join(", ")}.
Run nhr --help for details.`);
  process.exit(1);
}

let provider: Provider;
try {
  provider = getProvider(values.provider);
} catch (e) {
  console.error(`nhr: ${e instanceof Error ? e.message : String(e)}
Run nhr --help for valid --provider values.`);
  process.exit(1);
}

const model = values.model ?? provider.defaultModel;
let mcpSession;
try {
  mcpSession = await openMcpSession({
    workspaceRoot: workspace,
    profile: profileArg,
    noMcp: Boolean(values["no-mcp"]),
  });
} catch (e) {
  console.error(`nhr: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}

const agentModeRaw = values.mode ?? "single";
if (!isAgentMode(agentModeRaw)) {
  await mcpSession.shutdown();
  console.error(
    `nhr: unknown --mode "${agentModeRaw}". Choose single or orchestrator.`,
  );
  process.exit(1);
}
try {
  assertOrchestratorCompatible(agentModeRaw, profileArg);
} catch (e) {
  await mcpSession.shutdown();
  console.error(`nhr: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
const agentMode = agentModeRaw;
const sessionRoleId = orchestratorRoleIdForMode(agentMode);

let sessionTools;
let toolsByQualifiedName;
try {
  ({ tools: sessionTools, byQualifiedName: toolsByQualifiedName } = buildToolset({
    profile: profileArg,
    noBash: Boolean(values["no-bash"]),
    extensions: mcpSession.extensions,
    agentMode,
    roleId: sessionRoleId,
  }));
} catch (e) {
  await mcpSession.shutdown();
  console.error(`nhr: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}

const defaultSandbox: SandboxMode = profileArg === "full" ? "auto" : "none";
const sandboxRaw = values.sandbox ?? defaultSandbox;
if (sandboxRaw !== "auto" && sandboxRaw !== "none" && sandboxRaw !== "wsl") {
  console.error(`nhr: unknown --sandbox "${sandboxRaw}". Choose auto, none, or wsl.
Run nhr --help for details.`);
  process.exit(1);
}
setSandboxMode(sandboxRaw);

const defaultBashPolicy = defaultBashPolicyFor(profileArg, sandboxRaw);
const bashPolicyRaw = values["bash-policy"] ?? defaultBashPolicy;
if (bashPolicyRaw !== "auto" && bashPolicyRaw !== "prompt" && bashPolicyRaw !== "deny") {
  console.error(`nhr: unknown --bash-policy "${bashPolicyRaw}". Choose auto, prompt, or deny.
Run nhr --help for details.`);
  process.exit(1);
}
setBashPolicyMode(bashPolicyRaw as BashPolicyMode);

const harnessMode = oneShotRequested ? ("one-shot" as const) : ("repl" as const);
const useColor = shouldUseColor({
  forcePlain: Boolean(values["no-color"]),
});
const renderer = createAgentRenderer({
  provider,
  model,
  mode: harnessMode,
  useColor,
});

const trust = Boolean(values.trust);

const projectGuide = loadProjectGuide(workspace);
if (projectGuide.warning) {
  console.error(projectGuide.warning);
}

const skillCatalog = loadSkillCatalog({
  workspaceRoot: workspace,
  enabled: !values["no-skills"],
});
for (const line of skillCatalog.warnings) {
  console.error(line);
}

const skillsEnabled = !values["no-skills"];
setSkillRuntime({
  catalog: skillCatalog,
  profile: profileArg,
  skillsEnabled,
});

const promptBundle = assemblePrompt({
  guide: projectGuide,
  profile: profileArg,
  workspaceRoot: workspace,
  mode: harnessMode,
  trust,
  bashPolicy: getBashPolicyMode(),
  sandbox: getSandboxMode(),
  noBash: Boolean(values["no-bash"]),
  noMcp: Boolean(values["no-mcp"]),
  mcpServerNames: mcpSession.servers.map((s) => s.name),
  skills: { catalog: skillCatalog, enabled: skillsEnabled },
  agentMode,
  roleId: sessionRoleId,
});

const orchestratorCtx =
  agentMode === "orchestrator"
    ? {
        provider,
        model,
        sessionMode: harnessMode,
        trust,
        profile: profileArg,
        noBash: Boolean(values["no-bash"]),
        noMcp: Boolean(values["no-mcp"]),
        mcpServerNames: mcpSession.servers.map((s) => s.name),
        mcpExtensions: mcpSession.extensions,
        workspaceRoot: workspace,
        bashPolicy: getBashPolicyMode(),
        sandbox: getSandboxMode(),
        guide: projectGuide,
        skills: { catalog: skillCatalog, enabled: skillsEnabled },
        toolsByQualifiedName,
        onEvent: () => {},
      }
    : undefined;
setOrchestratorParentContext(orchestratorCtx);

const sessionOpts = {
  provider,
  model,
  tools: sessionTools,
  toolsByQualifiedName,
  system: promptBundle.system,
  onEvent: renderer.onEvent,
  renderer,
  trust,
};

if (oneShotRequested) {
  const resolved = resolveOneShotUserPrompt({
    catalog: skillCatalog,
    profile: profileArg,
    skillsEnabled: !values["no-skills"],
    prompt: values.prompt,
    invokeName: values.invoke,
    invokeArgLine: positionals.join(" "),
  });
  if (!resolved.ok) {
    console.error(`nhr: ${resolved.error}`);
    await mcpSession.shutdown();
    process.exit(1);
  }
  beginUserTurnSkills(resolved.skillName);
  const oneShotRl =
    trust && process.stdin.isTTY
      ? readline.createInterface({ input, output, terminal: true })
      : undefined;
  if (oneShotRl) {
    setAskUserPrompt(createReplAskUserPrompt(oneShotRl, { useColor }));
  }
  try {
    await runOneShot({ ...sessionOpts, prompt: resolved.prompt });
  } catch (e) {
    console.error(`nhr: ${e instanceof Error ? e.message : String(e)}`);
    await mcpSession.shutdown();
    process.exit(1);
  } finally {
    if (oneShotRl) {
      setAskUserPrompt(undefined);
      oneShotRl.close();
    }
    endUserTurnSkills();
    setOrchestratorParentContext(undefined);
  }
  await mcpSession.shutdown();
  process.exit(0);
}

printReplStartupBanner({
  version: pkgVersion,
  provider: provider.name,
  model,
  useColor,
});

let sessionStore: SessionStore;
if (values["no-session-store"]) {
  sessionStore = createNoopSessionStore();
} else {
  try {
    sessionStore = createSqliteSessionStore();
  } catch (e) {
    console.error(`nhr: session store: ${e instanceof Error ? e.message : String(e)}`);
    await mcpSession.shutdown();
    process.exit(1);
  }
}

if (values.resume && values["new-session"]) {
  console.error("nhr: --resume and --new-session cannot be used together");
  await mcpSession.shutdown();
  process.exit(1);
}
let session: { sessionId: string; messages: Message[] };
if (values.resume) {
  const resumed = sessionStore.resumeSession(workspace, values.resume);
  if (!resumed) {
    console.error(`nhr: no saved session matches "${values.resume}"`);
    await mcpSession.shutdown();
    process.exit(1);
  }
  session = resumed;
} else if (values["new-session"]) {
  session = sessionStore.startNewSession(workspace);
} else {
  session = sessionStore.openActiveSession(workspace);
}

try {
  await runRepl({
    ...sessionOpts,
    useColor,
    sessionStore,
    session,
    onShutdown: () => {
      setOrchestratorParentContext(undefined);
    },
    skillCatalog,
    toolProfile: profileArg,
    skillsEnabled: !values["no-skills"],
  });
} finally {
  setOrchestratorParentContext(undefined);
  await mcpSession.shutdown();
}
process.exit(0);
