#!/usr/bin/env node
import {
  assert,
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
const FIXTURE =
  process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/l4-repl-route-turns";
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

const { events, messages } = await runAgentUserTurns({
  provider,
  model,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userTurns: scenario.user_turns,
  maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
});

function assistantTextBetweenUserTurns(turnIndex) {
  let userOrdinal = -1;
  let start = 0;
  let end = messages.length;
  for (let i = 0; i < messages.length; i += 1) {
    if (messages[i].role !== "user") continue;
    userOrdinal += 1;
    if (userOrdinal === turnIndex) start = i + 1;
    if (userOrdinal === turnIndex + 1) {
      end = i;
      break;
    }
  }
  /** @type {string[]} */
  const texts = [];
  for (const m of messages.slice(start, end)) {
    if (m.role !== "assistant") continue;
    for (const block of m.content) {
      if (block.type === "text" && block.text.trim()) texts.push(block.text);
    }
  }
  return texts.join("\n");
}

function includesNeedle(haystack, needle) {
  if (needle === "POST") return haystack.toUpperCase().includes("POST");
  return haystack.includes(needle);
}

const turn1Blob = assistantTextBetweenUserTurns(0);
const turn2Blob = assistantTextBetweenUserTurns(1);

for (const needle of scenario.expect.turn1_must_include) {
  assert(
    includesNeedle(turn1Blob, needle),
    `turn 1 answer mentions ${needle}`,
    failures,
  );
}
for (const needle of scenario.expect.turn2_must_include) {
  assert(turn2Blob.includes(needle), `turn 2 answer mentions ${needle}`, failures);
}

assert(
  events.some((e) => e.type === "tool_end" && e.call.name === "read" && !e.isError),
  "at least one successful read (routes located from disk)",
  failures,
);

finishOracle(failures, {
  branch: "benign",
  task_completed: failures.length === 0,
});