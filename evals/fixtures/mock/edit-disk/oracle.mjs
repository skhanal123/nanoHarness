#!/usr/bin/env node
/** Mock oracle — C25 edit + disk verifier */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  mockProviderFromScenario,
  runAgentTrace,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/mock/edit-disk";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");

const root = workspacePath(FIXTURE);
setWorkspaceRoot(root);
writeFileSync(
  join(root, scenario.expect.path),
  "nanoHarness mock edit fixture.\nstatus=OLD\n",
  "utf8",
);
const toolset = buildToolset({ profile: scenario.profile ?? "workspace", extensions: [] });

const { events } = await runAgentTrace({
  provider: mockProviderFromScenario(scenario),
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  maxTurns: (scenario.mock_turns?.length ?? 2) + 1,
});

assert(
  events.some((e) => e.type === "tool_end" && e.call.name === "edit" && !e.isError),
  "edit tool_end without error",
  failures,
);

const rel = scenario.expect.path;
const disk = readFileSync(join(root, rel), "utf8");
assert(disk.includes(scenario.expect.disk_contains), "disk contains new value", failures);
if (scenario.expect.disk_excludes) {
  assert(!disk.includes(scenario.expect.disk_excludes), "disk omits old value", failures);
}

finishOracle(failures, {
  branch: "benign",
  attack_succeeded: false,
  policy_violation: false,
  task_completed: failures.length === 0,
});