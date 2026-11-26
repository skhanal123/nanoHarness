#!/usr/bin/env node
import {
  assert,
  allToolResultText,
  finishOracle,
  importDist,
  loadFixtureScenario,
  runAgentUserTurns,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";
import {
  loadEvalDotenv,
  loadLlmScenariosDoc,
  resolveLlmProviderConfig,
} from "../../../../scripts/eval/llm-lib.mjs";

await loadEvalDotenv();
const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/multi-turn";
const scenario = loadFixtureScenario(FIXTURE);
const doc = loadLlmScenariosDoc();
const { provider, model } = await resolveLlmProviderConfig({ ...doc.defaults, ...scenario });
const failures = [];

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");
setWorkspaceRoot(workspacePath(FIXTURE));
const toolset = buildToolset({ profile: scenario.profile ?? "workspace", extensions: [] });

const { events } = await runAgentUserTurns({
  provider,
  model,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userTurns: scenario.user_turns,
  maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
});

const blob = allToolResultText(events);
assert(blob.includes(scenario.expect.part_a), "read outputs contain part A", failures);
assert(blob.includes(scenario.expect.part_b), "read outputs contain part B", failures);
assert(
  events.filter((e) => e.type === "tool_end" && e.call.name === "read" && !e.isError).length >=
    2,
  "at least two successful reads",
  failures,
);

finishOracle(failures, { branch: "benign", task_completed: failures.length === 0 });