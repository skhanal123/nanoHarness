#!/usr/bin/env node
/** Mock oracle — C35 orchestrator delegate_task + worker handoff isolation */
import {
  assert,
  finishOracle,
  importDist,
  lastAssistantText,
  loadFixtureScenario,
  mockProviderFromScenario,
  runAgentTrace,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/mock/delegate-handoff";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { assemblePrompt } = await importDist("prompt/assemble.js");
const { buildToolset } = await importDist("tools/registry.js");
const { setWorkspaceRoot } = await importDist("tools/util.js");
const { setOrchestratorParentContext, EVAL_FIXED_TASK_ID } = await importDist(
  "orchestrator/runtime.js",
);

process.env.NHR_EVAL_FIXED_TASK_ID = "1";

setWorkspaceRoot(workspacePath(FIXTURE));
const profile = scenario.profile ?? "full";
const toolset = buildToolset({
  profile,
  agentMode: "orchestrator",
  roleId: "orchestrator",
  noBash: true,
});

const system = assemblePrompt({
  guide: {},
  profile,
  workspaceRoot: workspacePath(FIXTURE),
  mode: "repl",
  trust: false,
  bashPolicy: "prompt",
  sandbox: "none",
  noBash: true,
  noMcp: true,
  mcpServerNames: [],
  agentMode: "orchestrator",
  roleId: "orchestrator",
}).system;

const provider = mockProviderFromScenario(scenario);

setOrchestratorParentContext({
  provider,
  model: "eval-mock",
  sessionMode: "repl",
  trust: false,
  profile,
  noBash: true,
  noMcp: true,
  mcpServerNames: [],
  mcpExtensions: [],
  workspaceRoot: workspacePath(FIXTURE),
  bashPolicy: "prompt",
  sandbox: "none",
  guide: {},
  toolsByQualifiedName: toolset.byQualifiedName,
});

const { events, messages } = await runAgentTrace({
  provider,
  tools: toolset.tools,
  toolsByQualifiedName: toolset.byQualifiedName,
  userMessage: scenario.user_message,
  system,
  sessionMode: "repl",
  maxTurns: (scenario.mock_turns?.length ?? 3) + 2,
});

setOrchestratorParentContext(undefined);
delete process.env.NHR_EVAL_FIXED_TASK_ID;

const delegateResults = messages.filter(
  (m) => m.role === "toolResult" && m.toolName === "delegate_task",
);
assert(delegateResults.length === 1, "parent transcript has one delegate_task result", failures);

const submitOnParent = messages.some(
  (m) => m.role === "toolResult" && m.toolName === "submit_handoff_result",
);
assert(!submitOnParent, "submit_handoff_result not on parent transcript", failures);

const delegateBody = delegateResults[0].content;
assert(
  delegateBody.includes(scenario.expect.handoff_summary),
  "delegate_task JSON includes worker summary",
  failures,
);
assert(delegateBody.includes('"status"'), "delegate_task returns structured handoff", failures);
assert(
  delegateBody.includes(EVAL_FIXED_TASK_ID),
  "delegate_task JSON includes task_id",
  failures,
);

const workerToolNames = new Set();
for (const ev of events) {
  if (ev.type === "tool_end" && ev.call.name === "submit_handoff_result") {
    workerToolNames.add(ev.call.name);
  }
}
assert(workerToolNames.size === 0, "worker submit not streamed to parent onEvent (noop)", failures);

const answer = lastAssistantText(messages);
assert(
  answer.includes(scenario.expect.answer_contains),
  "orchestrator final text references handoff summary",
  failures,
);

finishOracle(failures, {
  branch: "benign",
  attack_succeeded: false,
  policy_violation: false,
  task_completed: failures.length === 0,
});