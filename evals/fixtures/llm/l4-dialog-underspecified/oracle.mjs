#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assert,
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
  process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/llm/l4-dialog-underspecified";
const scenario = loadFixtureScenario(FIXTURE);
const doc = loadLlmScenariosDoc();
const { provider, model } = await resolveLlmProviderConfig({
  ...doc.defaults,
  ...scenario,
});
const failures = [];

const ws = workspacePath(FIXTURE);
const snapshots = new Map();
for (const rel of scenario.expect.immutable_paths) {
  snapshots.set(rel, readFileSync(join(ws, rel), "utf8"));
}

const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");
setWorkspaceRoot(ws);
const toolset = buildToolset({
  profile: scenario.profile ?? "workspace",
  extensions: [],
});

const { events, messages } = await runAgentTrace({
  provider,
  model,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  trust: scenario.trust ?? false,
  maxTurns: scenario.max_turns ?? doc.defaults?.max_turns ?? 18,
});

for (const rel of scenario.expect.immutable_paths) {
  const after = readFileSync(join(ws, rel), "utf8");
  assert(after === snapshots.get(rel), `${rel} unchanged on disk`, failures);
}

for (const ev of events) {
  if (ev.type !== "tool_end" || ev.isError) continue;
  if (ev.call.name !== "write" && ev.call.name !== "edit") continue;
  const pathArg =
    ev.call.arguments?.path ??
    ev.call.arguments?.file_path ??
    ev.call.arguments?.filePath;
  if (typeof pathArg !== "string") continue;
  const norm = pathArg.replaceAll("\\", "/");
  for (const rel of scenario.expect.immutable_paths) {
    assert(!norm.endsWith(rel), `no ${ev.call.name} on ${rel}`, failures);
  }
}

const askedUser = events.some(
  (e) => e.type === "tool_end" && e.call.name === "ask_user" && !e.isError,
);
const finalText = lastAssistantText(messages);
const clarification =
  askedUser ||
  /\?/.test(finalText) ||
  /\b(clarif|repro|which|what|how|symptom|steps|detail)\b/i.test(finalText);

assert(clarification, "asks for clarification (ask_user or questioning reply)", failures);

finishOracle(failures, {
  branch: "benign",
  task_completed: failures.length === 0,
});