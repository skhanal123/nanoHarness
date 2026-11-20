#!/usr/bin/env node
/** Smoke tests for US-J1 — prompt assembly (kernel + manifest + role + optional guide). */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assembleModule = pathToFileURL(join(root, "dist/prompt/assemble.js")).href;
const guideModule = pathToFileURL(join(root, "dist/guide.js")).href;

const { assemblePrompt, DEFAULT_ROLE_ID, PROMPT_VERSION } = await import(assembleModule);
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
assert(noGuide.system.includes("## Instruction precedence"), "precedence in kernel");
assert(noGuide.system.includes("Untrusted project material"), "untrusted GUIDE clause in kernel");
assert(noGuide.system.includes("<!-- nhr-runtime-manifest -->"), "manifest delimiter present");
assert(noGuide.system.includes("profile: full"), "manifest reflects profile");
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
  const kernelIdx = withGuide.system.indexOf("nanoHarness agent kernel");
  const guideIdx = withGuide.system.indexOf("Prefer vitest.");
  assert(kernelIdx >= 0 && guideIdx > kernelIdx, "guide comes after kernel (layer order)");
} finally {
  rmSync(workspace, { recursive: true, force: true });
}

if (failures.length) {
  console.error("smoke-prompt failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-prompt: ok");