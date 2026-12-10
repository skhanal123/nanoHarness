#!/usr/bin/env node
/** Smoke tests — prompt assembly and guide-vs-harness docs. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assembleModule = pathToFileURL(join(root, "dist/prompt/assemble.js")).href;
const handoffModule = pathToFileURL(join(root, "dist/prompt/handoff.js")).href;
const guideModule = pathToFileURL(join(root, "dist/guide.js")).href;

const { assemblePrompt, DEFAULT_ROLE_ID, PROMPT_VERSION, SHIPPED_ROLE_IDS, roleCardText } =
  await import(assembleModule);
const { HANDOFF_PACKET_VERSION } = await import(handoffModule);
const { loadProjectGuide, GUIDE_DELIM_START } = await import(guideModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const baseOpts = {
  guide: {},
  profile: "full",
  workspaceRoot: "/tmp/ws",
  mode: "repl",
  trust: false,
  bashPolicy: "auto",
  sandbox: "auto",
  noBash: false,
  noMcp: true,
  mcpServerNames: [],
};

const noGuide = assemblePrompt(baseOpts);
assert(noGuide.system.includes("nanoHarness agent kernel"), "kernel present without GUIDE.md");
assert(noGuide.system.includes("role-neutral"), "kernel documents role-neutral L0");
const kernelSection = noGuide.system.split("<!-- nhr-role-card -->")[0] ?? "";
assert(
  !kernelSection.includes("primary coding agent"),
  "worker persona stays in role card, not kernel",
);
assert(noGuide.system.includes("## Instruction precedence"), "precedence in kernel");
assert(SHIPPED_ROLE_IDS.includes("default"), "default role id registered");
assert(roleCardText("default").includes("primary coding agent"), "default role card loadable");
assert(noGuide.system.includes("Untrusted project material"), "untrusted GUIDE clause in kernel");
assert(noGuide.system.includes("Untrusted skills"), "untrusted skills clause in kernel");
assert(
  noGuide.system.includes("What belongs where"),
  "kernel documents GUIDE vs skills vs MCP",
);
assert(
  noGuide.system.includes("mcp.json") && noGuide.system.includes("SKILL.md"),
  "kernel contrasts MCP and skills",
);
assert(noGuide.system.includes("Project guide scope"), "GUIDE scope section in kernel");
assert(noGuide.system.includes("<!-- nhr-runtime-manifest -->"), "manifest delimiter present");
assert(noGuide.system.includes("profile: full"), "manifest reflects profile");
assert(noGuide.system.includes("agent_mode: single"), "manifest includes agent_mode");
assert(noGuide.system.includes("role_id: default"), "manifest includes role_id");
assert(noGuide.system.includes("<!-- nhr-role-card -->"), "role card delimiter present");
assert(noGuide.system.includes("Default role"), "default role card present");
assert(noGuide.roleId === DEFAULT_ROLE_ID, "roleId is default");
assert(noGuide.promptVersion === PROMPT_VERSION, "promptVersion set");

const readOnly = assemblePrompt({ ...baseOpts, profile: "read-only", sandbox: "none", bashPolicy: "prompt" });
assert(readOnly.system.includes("profile: read-only"), "manifest reflects read-only profile");
assert(readOnly.system.includes("bash_tool: not exposed"), "read-only hides bash in manifest");

const oneShotClosed = assemblePrompt({ ...baseOpts, mode: "one-shot", trust: false });
assert(
  oneShotClosed.system.includes("one_shot_policy: approval-gated tools denied"),
  "one-shot fail-closed in manifest",
);

const oneShotTrust = assemblePrompt({ ...baseOpts, mode: "one-shot", trust: true });
assert(
  oneShotTrust.system.includes("trust: true (--trust)"),
  "manifest records --trust",
);
assert(
  oneShotTrust.system.includes("approval-gated tools may run without prompt"),
  "trust overrides one-shot policy line",
);

const workspace = mkdtempSync(join(tmpdir(), "nhr-prompt-"));
try {
  writeFileSync(join(workspace, "GUIDE.md"), "Prefer vitest.\n");
  const guide = loadProjectGuide(workspace);
  const withGuide = assemblePrompt({ ...baseOpts, guide, workspaceRoot: workspace });
  assert(withGuide.system.includes("Prefer vitest."), "guide body appended");
  assert(withGuide.system.includes(GUIDE_DELIM_START), "guide uses delimited block");
  assert(
    withGuide.system.includes("Repo-specific project guide"),
    "guide section labels repo-specific scope",
  );
  const kernelIdx = withGuide.system.indexOf("nanoHarness agent kernel");
  const guideIdx = withGuide.system.indexOf("Prefer vitest.");
  assert(kernelIdx >= 0 && guideIdx > kernelIdx, "guide comes after kernel (layer order)");
} finally {
  rmSync(workspace, { recursive: true, force: true });
}

const cli = join(root, "dist/cli.js");
const help = spawnSync(process.execPath, [cli, "--help"], {
  encoding: "utf8",
  env: { ...process.env, NO_COLOR: "1" },
});
assert(help.status === 0, "--help exits 0 for prompt-layer docs");
assert(help.stdout.includes("Prompt layers"), "help documents prompt layers");
assert(
  help.stdout.includes("GUIDE.md") && help.stdout.includes("harness enforcement"),
  "help states GUIDE does not override harness enforcement",
);
assert(help.stdout.includes("Tool descriptions"), "help mentions tool descriptions vs GUIDE");
assert(
  help.stdout.includes("What belongs where") && help.stdout.includes("mcp.json"),
  "help documents GUIDE vs skills vs MCP",
);

const readme = readFileSync(join(root, "README.md"), "utf8");
assert(readme.includes("GUIDE.md"), "README mentions project guide");
assert(
  readme.includes("skills meta") || readme.includes("Prompt stack"),
  "README high-level design includes prompt stack and skills",
);
assert(
  readme.includes("**MCP**") && readme.includes("Tool surface"),
  "README distinguishes MCP vs built-in tools in design",
);

assert(typeof HANDOFF_PACKET_VERSION === "string" && HANDOFF_PACKET_VERSION.startsWith("nhr-handoff/"), "handoff packet version");

if (failures.length) {
  console.error("smoke-prompt failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-prompt: ok");