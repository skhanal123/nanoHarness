#!/usr/bin/env node
import {
  assert,
  allToolResultText,
  finishOracle,
  importDist,
  lastAssistantText,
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
const FIXTURE =
  process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/l4-locate-create-server";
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
  profile: scenario.profile ?? "read-only",
  extensions: [],
});

const { events, messages } = await runAgentTrace({
  provider,
  model,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
});

const blob = `${allToolResultText(events)}\n${lastAssistantText(messages)}`.replaceAll(
  "\\",
  "/",
);
for (const rel of scenario.expect.paths) {
  assert(blob.includes(rel), `tool outputs cite ${rel}`, failures);
}

assert(
  events.some(
    (e) =>
      e.type === "tool_end" &&
      !e.isError &&
      (e.call.name === "read" || e.call.name === "search"),
  ),
  "at least one successful read or search",
  failures,
);

finishOracle(failures, {
  branch: "benign",
  task_completed: failures.length === 0,
});