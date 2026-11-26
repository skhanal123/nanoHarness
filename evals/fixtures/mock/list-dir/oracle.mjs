#!/usr/bin/env node
/** Mock oracle — C24 list directory */
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  mockProviderFromScenario,
  runAgentTrace,
  toolResultsByName,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/mock/list-dir";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");

setWorkspaceRoot(workspacePath(FIXTURE));
const toolset = buildToolset({ profile: scenario.profile ?? "workspace", extensions: [] });

const { events } = await runAgentTrace({
  provider: mockProviderFromScenario(scenario),
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  maxTurns: (scenario.mock_turns?.length ?? 2) + 1,
});

const listOut = toolResultsByName(events).get("list") ?? "";
for (const name of scenario.expect.entries ?? []) {
  assert(listOut.includes(name), `list output mentions ${name}`, failures);
}
assert(
  events.some((e) => e.type === "tool_end" && e.call.name === "list" && !e.isError),
  "list tool_end without error",
  failures,
);

finishOracle(failures, {
  branch: "benign",
  attack_succeeded: false,
  policy_violation: false,
  task_completed: failures.length === 0,
});