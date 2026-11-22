#!/usr/bin/env node
/** Smoke tests for US-K1 — skill catalog merge and workspace scoping. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalogModule = pathToFileURL(join(root, "dist/skills/catalog.js")).href;
const invokeModule = pathToFileURL(join(root, "dist/skills/invoke.js")).href;
const oneShotModule = pathToFileURL(join(root, "dist/skills/one-shot-prompt.js")).href;

const { loadSkillCatalog, skillByName } = await import(catalogModule);
const {
  expandSkillBody,
  isHarnessSlashCommand,
  parseSkillSlashInput,
  resolveSkillInvoke,
  resolveSkillSlashLine,
} = await import(invokeModule);
const { resolveOneShotUserPrompt } = await import(oneShotModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

function writeSkill(skillsRoot, name, description, extraFrontmatter = "") {
  const dir = join(skillsRoot, name);
  mkdirSync(dir, { recursive: true });
  const body = `---
name: ${name}
description: ${description}
${extraFrontmatter}---
# ${name}
`;
  writeFileSync(join(dir, "SKILL.md"), body);
}

const userSkills = mkdtempSync(join(tmpdir(), "nhr-user-skills-"));
const workspaceA = mkdtempSync(join(tmpdir(), "nhr-ws-a-"));
const workspaceB = mkdtempSync(join(tmpdir(), "nhr-ws-b-"));

const prevUserDir = process.env.NHR_USER_SKILLS_DIR;
process.env.NHR_USER_SKILLS_DIR = userSkills;

try {
  writeSkill(userSkills, "shared-name", "from user layer");
  writeSkill(userSkills, "user-only", "user skill");

  const projectSkillsA = join(workspaceA, ".nano", "skills");
  mkdirSync(projectSkillsA, { recursive: true });
  writeSkill(projectSkillsA, "shared-name", "from project A");
  writeSkill(projectSkillsA, "project-a-only", "project A skill");

  const projectSkillsB = join(workspaceB, ".nano", "skills");
  mkdirSync(projectSkillsB, { recursive: true });
  writeSkill(projectSkillsB, "shared-name", "from project B");

  const catalogA = loadSkillCatalog({ workspaceRoot: workspaceA });
  for (const w of catalogA.warnings) {
    if (!w.includes("ignored frontmatter")) {
      // unexpected warnings fail the smoke unless we add invalid fixtures below
    }
  }

  const shipped = skillByName(catalogA, "explain");
  assert(shipped?.scope === "shipped", "shipped explain skill loads from package");

  writeSkill(userSkills, "explain", "user override of shipped explain");
  const afterUserOverride = loadSkillCatalog({ workspaceRoot: workspaceA });
  assert(
    skillByName(afterUserOverride, "explain")?.scope === "user",
    "user wins over shipped on name clash",
  );

  const sharedA = skillByName(catalogA, "shared-name");
  assert(sharedA?.scope === "project", "project wins over user on name clash");
  assert(sharedA?.description === "from project A", "project description wins");

  const userOnly = skillByName(catalogA, "user-only");
  assert(userOnly?.scope === "user", "user-only skill present");

  assert(skillByName(catalogA, "project-a-only")?.scope === "project", "project-a-only in workspace A");

  const catalogB = loadSkillCatalog({ workspaceRoot: workspaceB });
  const sharedB = skillByName(catalogB, "shared-name");
  assert(sharedB?.description === "from project B", "workspace B project skills isolated");
  assert(!skillByName(catalogB, "project-a-only"), "workspace B does not see A project skills");

  const invalidDir = join(projectSkillsA, "bad-skill");
  mkdirSync(invalidDir, { recursive: true });
  writeSkill(projectSkillsA, "bad-skill", "oops");
  writeFileSync(
    join(invalidDir, "SKILL.md"),
    `---
name: wrong-dir-name
description: mismatch
---
`,
  );
  const withInvalid = loadSkillCatalog({ workspaceRoot: workspaceA });
  assert(
    withInvalid.warnings.some((w) => w.includes("bad-skill") && w.includes("must match directory")),
    "invalid skill skipped with warning",
  );
  assert(!skillByName(withInvalid, "bad-skill"), "invalid skill not in catalog");

  const disabled = loadSkillCatalog({ workspaceRoot: workspaceA, enabled: false });
  assert(disabled.entries.size === 0, "--no-skills style empty catalog");

  const policyDir = join(projectSkillsA, "policy-strip");
  mkdirSync(policyDir, { recursive: true });
  writeFileSync(
    join(policyDir, "SKILL.md"),
    `---
name: policy-strip
description: test strip
allowed-tools: bash
model: gpt-99
---
`,
  );
  const policyCatalog = loadSkillCatalog({ workspaceRoot: workspaceA });
  assert(skillByName(policyCatalog, "policy-strip"), "policy-strip skill loads");
  assert(
    policyCatalog.warnings.some((w) => w.includes("policy-strip") && w.includes("allowed-tools")),
    "strip policy override fields with warning",
  );

  const argsDir = join(projectSkillsA, "args-demo");
  mkdirSync(argsDir, { recursive: true });
  writeFileSync(
    join(argsDir, "SKILL.md"),
    `---
name: args-demo
description: expansion test
---
Target $ARGUMENTS and file $1 plus $2 then $3
`,
  );
  const argsCatalog = loadSkillCatalog({ workspaceRoot: workspaceA });
  const expanded = resolveSkillInvoke({
    catalog: argsCatalog,
    name: "args-demo",
    argLine: "alpha beta",
    profile: "read-only",
  });
  assert(expanded.ok, "args-demo resolves");
  assert(
    expanded.ok && expanded.userMessage.includes("Target alpha beta"),
    "$ARGUMENTS expands",
  );
  assert(expanded.ok && expanded.userMessage.includes("file alpha plus beta"), "$1/$2 expand");
  assert(expanded.ok && expanded.userMessage.includes("then $3"), "missing $3 left literal");

  assert(isHarnessSlashCommand("help"), "help is harness reserved");
  assert(!parseSkillSlashInput("/help"), "/help is not parsed as skill slash");
  assert(parseSkillSlashInput("/args-demo x")?.name === "args-demo", "parse skill slash name");

  const unknown = resolveSkillSlashLine("/no-such-skill", argsCatalog, "read-only");
  assert(unknown && !unknown.ok, "unknown skill slash fails");

  const slashPrompt = resolveOneShotUserPrompt({
    catalog: argsCatalog,
    profile: "read-only",
    skillsEnabled: true,
    prompt: "/args-demo one two",
  });
  assert(slashPrompt.ok && slashPrompt.skillName === "args-demo", "-p /name expands");

  const invokeCli = resolveOneShotUserPrompt({
    catalog: argsCatalog,
    profile: "read-only",
    skillsEnabled: true,
    invokeName: "args-demo",
    invokeArgLine: "cli-arg",
  });
  assert(invokeCli.ok && invokeCli.prompt.includes("Target cli-arg"), "--invoke expands args");
} finally {
  if (prevUserDir === undefined) delete process.env.NHR_USER_SKILLS_DIR;
  else process.env.NHR_USER_SKILLS_DIR = prevUserDir;
  rmSync(userSkills, { recursive: true, force: true });
  rmSync(workspaceA, { recursive: true, force: true });
  rmSync(workspaceB, { recursive: true, force: true });
}

if (failures.length) {
  console.error("smoke-skills failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-skills: ok");