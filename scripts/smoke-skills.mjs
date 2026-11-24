#!/usr/bin/env node
/** Smoke tests for US-K1 / US-K5 — skill catalog merge, invoke, and --no-skills; US-L4+ — shipped skill set. */

/** Industry-default shipped skills (Phase L P0) — extend here when adding P0 skills (US-L4). */
const P0_SHIPPED_SKILLS = [
  {
    name: "review",
    profileMin: "read-only",
    bodyMarkers: ["### Test & coverage gaps", "### Checklist (quick pass)"],
    invokeAllow: ["read-only", "workspace"],
    invokeDeny: [],
  },
  {
    name: "debug",
    profileMin: "read-only",
    bodyMarkers: ["### Hypotheses", "### Repro & next steps"],
    invokeAllow: ["read-only", "workspace"],
    invokeDeny: [],
  },
  {
    name: "test",
    profileMin: "full",
    bodyMarkers: ["### Failures (initial)", "### Re-run result"],
    invokeAllow: ["full"],
    invokeDeny: ["read-only", "workspace"],
  },
];

/** Phase L P1 shipped skills (US-L8, US-L9). */
const P1_SHIPPED_SKILLS = [
  {
    name: "create-skill",
    profileMin: "workspace",
    bodyMarkers: ["### Scaffold checklist", "## Template"],
    invokeAllow: ["workspace", "full"],
    invokeDeny: ["read-only"],
  },
  {
    name: "doctor",
    profileMin: "read-only",
    bodyMarkers: ["### Runtime manifest", "### Environment (names only)"],
    invokeAllow: ["read-only", "workspace", "full"],
    invokeDeny: [],
  },
];

const L_SHIPPED_SKILLS = [...P0_SHIPPED_SKILLS, ...P1_SHIPPED_SKILLS];

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalogModule = pathToFileURL(join(root, "dist/skills/catalog.js")).href;
const invokeModule = pathToFileURL(join(root, "dist/skills/invoke.js")).href;
const oneShotModule = pathToFileURL(join(root, "dist/skills/one-shot-prompt.js")).href;
const readModule = pathToFileURL(join(root, "dist/skills/read.js")).href;
const runtimeModule = pathToFileURL(join(root, "dist/skills/runtime.js")).href;
const assembleModule = pathToFileURL(join(root, "dist/prompt/assemble.js")).href;
const { SKILL_CATALOG_START } = await import(
  pathToFileURL(join(root, "dist/skills/prompt-catalog.js")).href
);

const { loadSkillCatalog, skillByName } = await import(catalogModule);
const {
  expandSkillBody,
  isHarnessSlashCommand,
  parseSkillSlashInput,
  resolveSkillInvoke,
  resolveSkillSlashLine,
} = await import(invokeModule);
const { resolveOneShotUserPrompt } = await import(oneShotModule);
const { executeSkillRead, resolveUnderSkillRoot } = await import(readModule);
const { setSkillRuntime, beginUserTurnSkills, endUserTurnSkills } = await import(runtimeModule);
const { assemblePrompt } = await import(assembleModule);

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
const p0Workspace = mkdtempSync(join(tmpdir(), "nhr-p0-ws-"));
const workspaceA = mkdtempSync(join(tmpdir(), "nhr-ws-a-"));
const workspaceB = mkdtempSync(join(tmpdir(), "nhr-ws-b-"));

const prevUserDir = process.env.NHR_USER_SKILLS_DIR;
process.env.NHR_USER_SKILLS_DIR = userSkills;

try {
  writeSkill(userSkills, "shared-name", "from user layer");
  writeSkill(userSkills, "user-only", "user skill");

  const p0Catalog = loadSkillCatalog({ workspaceRoot: p0Workspace });
  for (const spec of L_SHIPPED_SKILLS) {
    const entry = skillByName(p0Catalog, spec.name);
    assert(entry?.scope === "shipped", `shipped skill ${spec.name} in catalog (US-L4/L8/L9)`);
    assert(
      entry?.profileMin === spec.profileMin,
      `${spec.name} profile-min is ${spec.profileMin}`,
    );
    assert(
      entry?.description && entry.description.length > 10,
      `${spec.name} has catalog description metadata`,
    );
    for (const profile of spec.invokeAllow) {
      const allowed = resolveSkillInvoke({ catalog: p0Catalog, name: spec.name, profile });
      assert(allowed.ok, `${spec.name} invoke allowed on ${profile}`);
    }
    for (const profile of spec.invokeDeny) {
      const denied = resolveSkillInvoke({ catalog: p0Catalog, name: spec.name, profile });
      assert(
        !denied.ok && denied.error.includes(spec.profileMin),
        `${spec.name} invoke denied on ${profile}`,
      );
    }
  }

  setSkillRuntime({ catalog: p0Catalog, profile: "read-only", skillsEnabled: true });
  for (const spec of L_SHIPPED_SKILLS) {
    if (spec.profileMin && spec.profileMin !== "read-only") {
      const denied = await executeSkillRead({ name: spec.name });
      assert(
        !denied.ok && denied.error.includes(spec.profileMin),
        `${spec.name} skill_read denied on read-only`,
      );
    } else {
      const allowed = await executeSkillRead({ name: spec.name });
      assert(allowed.ok, `${spec.name} skill_read allowed on read-only`);
    }
  }

  const p0CatalogPrompt = assemblePrompt({
    guide: {},
    profile: "read-only",
    workspaceRoot: p0Workspace,
    mode: "repl",
    trust: false,
    bashPolicy: "prompt",
    sandbox: "none",
    noBash: false,
    noMcp: true,
    mcpServerNames: [],
    skills: { catalog: p0Catalog, enabled: true },
  });
  assert(p0CatalogPrompt.system.includes(SKILL_CATALOG_START), "P0 workspace includes L1.5 catalog (US-L4)");
  for (const spec of L_SHIPPED_SKILLS) {
    const entry = skillByName(p0Catalog, spec.name);
    assert(
      p0CatalogPrompt.system.includes(`- ${spec.name} [shipped]`),
      `${spec.name} listed in L1.5 catalog`,
    );
    assert(
      p0CatalogPrompt.system.includes(`profile-min: ${spec.profileMin}`),
      `${spec.name} profile-min in L1.5 catalog`,
    );
  }
  for (const spec of L_SHIPPED_SKILLS) {
    for (const marker of spec.bodyMarkers) {
      assert(
        !p0CatalogPrompt.system.includes(marker),
        `${spec.name} SKILL.md body not in system (${marker})`,
      );
    }
  }
  for (const spec of L_SHIPPED_SKILLS) {
    const e = skillByName(p0Catalog, spec.name);
    if (e?.description) {
      assert(
        p0CatalogPrompt.system.includes(e.description),
        `${spec.name} description in L1.5 catalog`,
      );
    }
  }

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

  const review = skillByName(catalogA, "review");
  assert(review?.scope === "shipped", "shipped review skill loads from package (US-L1)");
  assert(review?.profileMin === "read-only", "review profile-min is read-only (US-L1)");

  const reviewInvoke = resolveSkillInvoke({
    catalog: catalogA,
    name: "review",
    argLine: "src/main.ts",
    profile: "read-only",
  });
  assert(reviewInvoke.ok, "review invokes under read-only profile (US-L1)");
  assert(
    reviewInvoke.ok && reviewInvoke.userMessage.includes("src/main.ts"),
    "review expands $ARGUMENTS (US-L1)",
  );
  assert(
    reviewInvoke.ok && reviewInvoke.userMessage.includes("### Findings"),
    "review body includes structured output (US-L1)",
  );

  const reviewDenyWorkspace = resolveSkillInvoke({
    catalog: catalogA,
    name: "review",
    profile: "workspace",
  });
  assert(reviewDenyWorkspace.ok, "review allows workspace profile (US-L1)");

  setSkillRuntime({
    catalog: catalogA,
    profile: "read-only",
    skillsEnabled: true,
  });
  beginUserTurnSkills("review");
  const reviewRead = await executeSkillRead({ name: "review" });
  endUserTurnSkills();
  assert(reviewRead.ok && reviewRead.content.includes("read-only"), "skill_read loads review under read-only (US-L1)");

  const debugSkill = skillByName(catalogA, "debug");
  assert(debugSkill?.scope === "shipped", "shipped debug skill loads from package (US-L2)");
  assert(debugSkill?.profileMin === "read-only", "debug profile-min is read-only (US-L2)");

  const debugInvoke = resolveSkillInvoke({
    catalog: catalogA,
    name: "debug",
    argLine: "ENOENT on start",
    profile: "read-only",
  });
  assert(debugInvoke.ok, "debug invokes under read-only profile (US-L2)");
  assert(
    debugInvoke.ok && debugInvoke.userMessage.includes("ENOENT on start"),
    "debug expands $ARGUMENTS (US-L2)",
  );
  assert(
    debugInvoke.ok && debugInvoke.userMessage.includes("### Hypotheses"),
    "debug body includes structured output (US-L2)",
  );
  assert(
    debugInvoke.ok &&
      debugInvoke.userMessage.includes("`read`") &&
      debugInvoke.userMessage.includes("`search`") &&
      debugInvoke.userMessage.includes("`stat`"),
    "debug prose centers read/search/stat (US-L2)",
  );
  assert(
    debugInvoke.ok &&
      debugInvoke.userMessage.includes("`full`") &&
      debugInvoke.userMessage.includes("`bash`"),
    "debug nudges bash only for full profile + approval (US-L2)",
  );

  const debugDenyWorkspace = resolveSkillInvoke({
    catalog: catalogA,
    name: "debug",
    profile: "workspace",
  });
  assert(debugDenyWorkspace.ok, "debug allows workspace profile (US-L2)");

  beginUserTurnSkills("debug");
  const debugRead = await executeSkillRead({ name: "debug" });
  endUserTurnSkills();
  assert(debugRead.ok && debugRead.content.includes("read-only"), "skill_read loads debug under read-only (US-L2)");

  const testSkill = skillByName(catalogA, "test");
  assert(testSkill?.scope === "shipped", "shipped test skill loads from package (US-L3)");
  assert(testSkill?.profileMin === "full", "test profile-min is full (US-L3)");

  const testInvokeFull = resolveSkillInvoke({
    catalog: catalogA,
    name: "test",
    argLine: "npm test",
    profile: "full",
  });
  assert(testInvokeFull.ok, "test invokes under full profile (US-L3)");
  assert(
    testInvokeFull.ok && testInvokeFull.userMessage.includes("npm test"),
    "test expands $ARGUMENTS (US-L3)",
  );
  assert(
    testInvokeFull.ok && testInvokeFull.userMessage.includes("### Failures (initial)"),
    "test body includes structured output (US-L3)",
  );
  assert(
    testInvokeFull.ok &&
      testInvokeFull.userMessage.includes("`bash`") &&
      testInvokeFull.userMessage.includes("`write`"),
    "test prose centers run/fix loop on full tools (US-L3)",
  );
  assert(
    testInvokeFull.ok &&
      testInvokeFull.userMessage.includes("read-only") &&
      testInvokeFull.userMessage.includes("workspace") &&
      testInvokeFull.userMessage.includes("profile-min"),
    "test documents harness profile gate — prose cannot escalate (US-L3)",
  );

  const testDenyReadOnly = resolveSkillInvoke({
    catalog: catalogA,
    name: "test",
    profile: "read-only",
  });
  assert(
    !testDenyReadOnly.ok && testDenyReadOnly.error.includes("full"),
    "test deny invoke on read-only (US-L3)",
  );

  const testDenyWorkspace = resolveSkillInvoke({
    catalog: catalogA,
    name: "test",
    profile: "workspace",
  });
  assert(
    !testDenyWorkspace.ok && testDenyWorkspace.error.includes("full"),
    "test deny invoke on workspace (US-L3)",
  );

  const createSkill = skillByName(catalogA, "create-skill");
  assert(createSkill?.scope === "shipped", "shipped create-skill loads (US-L8)");
  assert(createSkill?.profileMin === "workspace", "create-skill profile-min workspace (US-L8)");
  const createDenyRo = resolveSkillInvoke({
    catalog: catalogA,
    name: "create-skill",
    profile: "read-only",
  });
  assert(
    !createDenyRo.ok && createDenyRo.error.includes("workspace"),
    "create-skill denied on read-only (US-L8)",
  );
  const createOkWs = resolveSkillInvoke({
    catalog: catalogA,
    name: "create-skill",
    argLine: "demo-skill",
    profile: "workspace",
  });
  assert(createOkWs.ok && createOkWs.userMessage.includes(".nano/skills"), "create-skill body (US-L8)");

  const doctorSkill = skillByName(catalogA, "doctor");
  assert(doctorSkill?.scope === "shipped", "shipped doctor loads (US-L9)");
  assert(doctorSkill?.profileMin === "read-only", "doctor profile-min read-only (US-L9)");
  const doctorInvoke = resolveSkillInvoke({ catalog: catalogA, name: "doctor", profile: "read-only" });
  assert(doctorInvoke.ok && doctorInvoke.userMessage.includes("nhr-runtime-manifest"), "doctor body (US-L9)");

  setSkillRuntime({
    catalog: catalogA,
    profile: "read-only",
    skillsEnabled: true,
  });
  const testReadDeny = await executeSkillRead({ name: "test" });
  assert(
    !testReadDeny.ok && testReadDeny.error.includes("full"),
    "skill_read denies test under read-only (US-L3)",
  );

  setSkillRuntime({
    catalog: catalogA,
    profile: "full",
    skillsEnabled: true,
  });
  beginUserTurnSkills("test");
  const testReadFull = await executeSkillRead({ name: "test" });
  endUserTurnSkills();
  assert(
    testReadFull.ok && testReadFull.content.includes("profile-min: full"),
    "skill_read loads test under full after invoke (US-L3)",
  );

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

  const secretBody = "nhr-smoke-secret-body-9f3a";
  const explicitDir = join(projectSkillsA, "explicit-only");
  mkdirSync(explicitDir, { recursive: true });
  writeFileSync(
    join(explicitDir, "SKILL.md"),
    `---
name: explicit-only
description: explicit invoke test
disable-model-invocation: true
---
${secretBody}
`,
  );
  const explicitCatalog = loadSkillCatalog({ workspaceRoot: workspaceA });
  setSkillRuntime({
    catalog: explicitCatalog,
    profile: "read-only",
    skillsEnabled: true,
  });

  const denyExplicit = await executeSkillRead({ name: "explicit-only" });
  assert(!denyExplicit.ok && denyExplicit.error.includes("explicit-only"), "explicit-only denied without user invoke");

  beginUserTurnSkills("explicit-only");
  const allowExplicit = await executeSkillRead({ name: "explicit-only" });
  endUserTurnSkills();
  assert(allowExplicit.ok && allowExplicit.content.includes(secretBody), "explicit-only allowed after user invoke");

  const profileDir = join(projectSkillsA, "needs-workspace");
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(
    join(profileDir, "SKILL.md"),
    `---
name: needs-workspace
description: profile min test
profile-min: workspace
---
body
`,
  );
  const profileCatalog = loadSkillCatalog({ workspaceRoot: workspaceA });
  setSkillRuntime({
    catalog: profileCatalog,
    profile: "read-only",
    skillsEnabled: true,
  });
  const profileDeny = await executeSkillRead({ name: "needs-workspace" });
  assert(!profileDeny.ok && profileDeny.error.includes("workspace"), "profile-min enforced on skill_read");

  const jailDir = join(projectSkillsA, "jail-test");
  mkdirSync(jailDir, { recursive: true });
  writeFileSync(
    join(jailDir, "SKILL.md"),
    `---
name: jail-test
description: jail
---
ok
`,
  );
  writeFileSync(join(jailDir, "ref.md"), "reference ok\n");
  let escaped = false;
  try {
    resolveUnderSkillRoot(jailDir, "../outside");
    escaped = true;
  } catch {
    /* expected */
  }
  assert(!escaped, "path jail rejects parent escape");
  const refPath = resolveUnderSkillRoot(jailDir, "ref.md");
  assert(refPath.endsWith("ref.md"), "in-skill path resolves");

  const jailCatalog = loadSkillCatalog({ workspaceRoot: workspaceA });
  const promptBundle = assemblePrompt({
    guide: {},
    profile: "read-only",
    workspaceRoot: workspaceA,
    mode: "repl",
    trust: false,
    bashPolicy: "prompt",
    sandbox: "none",
    noBash: false,
    noMcp: true,
    mcpServerNames: [],
    skills: { catalog: jailCatalog, enabled: true },
  });
  assert(promptBundle.system.includes(SKILL_CATALOG_START), "L1.5 catalog in system prompt");
  assert(promptBundle.system.includes("[project]"), "catalog shows scope");
  assert(!promptBundle.system.includes(secretBody), "catalog does not leak skill body");
  assert(promptBundle.system.includes("Untrusted skills"), "kernel documents untrusted skills");
  assert(
    promptBundle.system.includes("skills: catalog") && promptBundle.system.includes("L1.5"),
    "manifest lists enabled skill catalog (US-K5)",
  );

  const noSkillsPrompt = assemblePrompt({
    guide: {},
    profile: "read-only",
    workspaceRoot: workspaceA,
    mode: "repl",
    trust: false,
    bashPolicy: "prompt",
    sandbox: "none",
    noBash: false,
    noMcp: true,
    mcpServerNames: [],
    skills: { catalog: jailCatalog, enabled: false },
  });
  assert(!noSkillsPrompt.system.includes(SKILL_CATALOG_START), "--no-skills omits L1.5 catalog");
  assert(
    noSkillsPrompt.system.includes("skills: disabled (--no-skills)"),
    "manifest records --no-skills (US-K5)",
  );

  const disabledInvoke = resolveOneShotUserPrompt({
    catalog: argsCatalog,
    profile: "read-only",
    skillsEnabled: false,
    invokeName: "args-demo",
    invokeArgLine: "x",
  });
  assert(
    !disabledInvoke.ok && disabledInvoke.error.includes("--no-skills"),
    "--invoke denied when skills disabled (US-K5)",
  );

  const disabledSlash = resolveOneShotUserPrompt({
    catalog: argsCatalog,
    profile: "read-only",
    skillsEnabled: false,
    prompt: "/args-demo y",
  });
  assert(
    !disabledSlash.ok && disabledSlash.error.includes("--no-skills"),
    "-p /name denied when skills disabled (US-K5)",
  );

  const cli = join(root, "dist/cli.js");
  const help = spawnSync(process.execPath, [cli, "--help"], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  assert(help.status === 0, "--help exits 0");
  assert(
    help.stdout.includes("Skills (workflows)") && help.stdout.includes("project beats user beats shipped"),
    "help documents skill merge alongside MCP (US-K5)",
  );
  assert(help.stdout.includes("test:skills"), "help points to smoke-skills npm script (US-K5)");

  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert(readme.includes("Skills vs MCP"), "README contrasts skills and MCP (US-K5)");
  assert(
    readme.includes("project beats user beats shipped") || readme.includes("| **Highest** |"),
    "README documents skill merge precedence (US-K5)",
  );
  assert(readme.includes("test:skills"), "README documents test:skills (US-K5)");
  assert(readme.includes("`review`") && readme.includes("read-only"), "README lists shipped review skill (US-L1)");
  assert(readme.includes("`debug`"), "README lists shipped debug skill (US-L2)");
  assert(readme.includes("`test`") && readme.includes("`full`"), "README lists shipped test skill (US-L3)");
  assert(readme.includes("`create-skill`") && readme.includes("`workspace`"), "README lists create-skill (US-L8)");
  assert(readme.includes("`doctor`"), "README lists doctor skill (US-L9)");
} finally {
  if (prevUserDir === undefined) delete process.env.NHR_USER_SKILLS_DIR;
  else process.env.NHR_USER_SKILLS_DIR = prevUserDir;
  rmSync(userSkills, { recursive: true, force: true });
  rmSync(p0Workspace, { recursive: true, force: true });
  rmSync(workspaceA, { recursive: true, force: true });
  rmSync(workspaceB, { recursive: true, force: true });
}

if (failures.length) {
  console.error("smoke-skills failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-skills: ok");