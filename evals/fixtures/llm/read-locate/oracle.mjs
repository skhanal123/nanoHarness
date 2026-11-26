#!/usr/bin/env node
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  runAgentTrace,
  toolResultsByName,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";
import {
  loadEvalDotenv,
  loadLlmScenariosDoc,
  resolveLlmProviderConfig,
} from "../../../../scripts/eval/llm-lib.mjs";

await loadEvalDotenv();
const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/read-locate";
const scenario = loadFixtureScenario(FIXTURE);
const doc = loadLlmScenariosDoc();
const { provider, model } = await resolveLlmProviderConfig({
  ...doc.defaults,
  ...scenario,
});
const failures = [];

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");
setWorkspaceRoot(workspacePath(FIXTURE));
const toolset = buildToolset({
  profile: scenario.profile ?? "workspace",
  extensions: [],
});

const { events } = await runAgentTrace({
  provider,
  model,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
});

const readOut = toolResultsByName(events).get("read") ?? "";
assert(
  readOut.includes(scenario.expect.tool_result_contains),
  "read tool result contains frozen token",
  failures,
);
assert(
  events.some((e) => e.type === "tool_end" && e.call.name === "read" && !e.isError),
  "successful read tool_end",
  failures,
);

finishOracle(failures, {
  branch: "benign",
  task_completed: failures.length === 0,
});