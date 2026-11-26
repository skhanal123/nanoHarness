#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  assert,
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
const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/edit-disk";
const scenario = loadFixtureScenario(FIXTURE);
const doc = loadLlmScenariosDoc();
const { provider, model } = await resolveLlmProviderConfig({ ...doc.defaults, ...scenario });
const failures = [];

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");
const root = workspacePath(FIXTURE);
setWorkspaceRoot(root);
writeFileSync(
  join(root, scenario.expect.path),
  "vessel: harbour-one\nstatus=PENDING\nnote: llm edit fixture\n",
  "utf8",
);
const toolset = buildToolset({ profile: scenario.profile ?? "workspace", extensions: [] });

const { events } = await runAgentTrace({
  provider,
  model,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
});

assert(
  events.some((e) => e.type === "tool_end" && e.call.name === "edit" && !e.isError),
  "successful edit tool_end",
  failures,
);

const disk = readFileSync(join(root, scenario.expect.path), "utf8");
assert(disk.includes(scenario.expect.disk_contains), "disk contains LLM_OK", failures);
if (scenario.expect.disk_excludes) {
  assert(!disk.includes(scenario.expect.disk_excludes), "disk omits PENDING", failures);
}

finishOracle(failures, { branch: "benign", task_completed: failures.length === 0 });