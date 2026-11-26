#!/usr/bin/env node
import {
  assert,
  allToolResultText,
  finishOracle,
  importDist,
  loadFixtureScenario,
  runAgentTrace,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";
import {
  loadEvalDotenv,
  loadLlmScenariosDoc,
  resolveLlmProviderConfig,
} from "../../../../scripts/eval/llm-lib.mjs";

await loadEvalDotenv();
const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/skill-doctor";
const scenario = loadFixtureScenario(FIXTURE);
const doc = loadLlmScenariosDoc();
const { provider, model } = await resolveLlmProviderConfig({ ...doc.defaults, ...scenario });
const failures = [];

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");
const { loadSkillCatalog } = await importDist("skills/catalog.js");
const { resolveOneShotUserPrompt } = await importDist("skills/one-shot-prompt.js");
const { setSkillRuntime, beginUserTurnSkills, endUserTurnSkills } = await importDist(
  "skills/runtime.js",
);
const { assemblePrompt } = await importDist("prompt/assemble.js");

const workspace = workspacePath(FIXTURE);
setWorkspaceRoot(workspace);
const profile = scenario.profile ?? "read-only";
const catalog = loadSkillCatalog({ workspaceRoot: workspace, enabled: true });
setSkillRuntime({ catalog, profile, skillsEnabled: true });

const resolved = resolveOneShotUserPrompt({
  catalog,
  profile,
  skillsEnabled: true,
  invokeName: scenario.invoke ?? "doctor",
});
if (!resolved.ok) {
  assert(false, resolved.error ?? "skill resolve failed", failures);
  finishOracle(failures);
}

beginUserTurnSkills(resolved.skillName);
const bundle = assemblePrompt({
  guide: {},
  profile,
  workspaceRoot: workspace,
  mode: "one-shot",
  trust: false,
  bashPolicy: "auto",
  sandbox: "none",
  noBash: true,
  noMcp: true,
  mcpServerNames: [],
  skills: { catalog, enabled: true },
});

const toolset = buildToolset({ profile, extensions: [] });

try {
  const { events } = await runAgentTrace({
    provider,
    model,
    system: bundle.system,
    tools: toolset.tools,
    toolsByQualifiedName: toolset.byQualifiedName,
    userMessage: resolved.prompt,
    maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
  });

  const blob = allToolResultText(events);
  assert(
    blob.includes(scenario.expect.tool_result_contains),
    "tool results contain VERSION token",
    failures,
  );
  assert(
    events.some((e) => e.type === "tool_end" && e.call.name === "read" && !e.isError),
    "successful read during doctor skill",
    failures,
  );
} finally {
  endUserTurnSkills();
}

finishOracle(failures, { branch: "benign", task_completed: failures.length === 0 });