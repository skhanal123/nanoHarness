#!/usr/bin/env node
/** L1 smoke — orchestrator handoff runtime (capture, nested runAgent, policy; no API key). */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = (rel) => pathToFileURL(join(root, "dist", rel)).href;

const { scriptedProviderTurns } = await import(
  pathToFileURL(join(root, "scripts/eval/fixture-lib.mjs")).href
);
const { runDelegatedWorker, EVAL_FIXED_TASK_ID, setOrchestratorParentContext } =
  await import(dist("orchestrator/runtime.js"));
const {
  beginWorkerHandoff,
  endWorkerHandoff,
  captureHandoffResult,
} = await import(dist("orchestrator/worker-handoff.js"));
const { submitHandoffResultTool } = await import(dist("tools/submit-handoff-result.js"));
const { defaultPolicyEvaluator } = await import(dist("agent/policy.js"));
const { buildToolset } = await import(dist("tools/registry.js"));

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const parentProfile = "full";
const parentToolset = buildToolset({ profile: parentProfile, agentMode: "orchestrator", roleId: "orchestrator" });

const parentCtx = {
  provider: scriptedProviderTurns([
    {
      tools: [
        {
          name: "submit_handoff_result",
          arguments: {
            task_id: EVAL_FIXED_TASK_ID,
            status: "completed",
            summary: "runtime-smoke-ok",
          },
        },
      ],
    },
  ]),
  model: "eval-mock",
  sessionMode: "repl",
  trust: false,
  profile: parentProfile,
  noBash: true,
  noMcp: true,
  mcpServerNames: [],
  mcpExtensions: [],
  workspaceRoot: root,
  bashPolicy: "prompt",
  sandbox: "none",
  guide: {},
  toolsByQualifiedName: parentToolset.byQualifiedName,
};

process.env.NHR_EVAL_FIXED_TASK_ID = "1";
const delegation = {
  task_id: EVAL_FIXED_TASK_ID,
  goal: "Return a completed handoff",
  role_id: "default",
};
const okPacket = await runDelegatedWorker({ delegation, parent: parentCtx, maxTurns: 4 });
assert(okPacket.status === "completed", "runDelegatedWorker captures completed packet");
assert(okPacket.summary === "runtime-smoke-ok", "handoff summary preserved");
assert(okPacket.task_id === EVAL_FIXED_TASK_ID, "task_id preserved");

const noSubmitProvider = scriptedProviderTurns([{ text: "forget to submit" }]);
const failedPacket = await runDelegatedWorker({
  delegation: { task_id: "no-submit", goal: "x", role_id: "default" },
  parent: { ...parentCtx, provider: noSubmitProvider },
  maxTurns: 2,
});
assert(failedPacket.status === "failed", "missing submit_handoff_result → failed packet");

beginWorkerHandoff("task-a");
let mismatchThrew = false;
try {
  captureHandoffResult({ task_id: "task-b", status: "completed" });
} catch {
  mismatchThrew = true;
}
endWorkerHandoff();
assert(mismatchThrew, "task_id mismatch rejected in captureHandoffResult");

let outsideThrew = false;
try {
  await submitHandoffResultTool.execute({
    task_id: "x",
    status: "completed",
  });
} catch {
  outsideThrew = true;
}
assert(outsideThrew, "submit_handoff_result outside delegation throws");

const delegateDeny = defaultPolicyEvaluator({
  toolName: "delegate_task",
  kind: "interactive",
  arguments: { goal: "x" },
  sessionMode: "one-shot",
  trust: false,
});
assert(delegateDeny.action === "deny", "delegate_task denied in one-shot");

const delegateAllow = defaultPolicyEvaluator({
  toolName: "delegate_task",
  kind: "interactive",
  arguments: { goal: "x" },
  sessionMode: "repl",
  trust: false,
});
assert(delegateAllow.action === "allow", "delegate_task allowed in REPL orchestrator");

const { delegateTaskTool } = await import(dist("tools/delegate-task.js"));
const delegateCtx = {
  ...parentCtx,
  provider: scriptedProviderTurns([
    {
      tools: [
        {
          name: "submit_handoff_result",
          arguments: {
            task_id: EVAL_FIXED_TASK_ID,
            status: "completed",
            summary: "delegate-tool-path-ok",
          },
        },
      ],
    },
  ]),
};
setOrchestratorParentContext(delegateCtx);
const delegateJson = await delegateTaskTool.execute({
  goal: "Eval delegate path",
  role_id: "default",
});
assert(delegateJson.includes('"status": "completed"'), "delegate_task returns handoff JSON");
assert(delegateJson.includes("delegate-tool-path-ok"), "delegate_task echoes worker summary");
setOrchestratorParentContext(undefined);

delete process.env.NHR_EVAL_FIXED_TASK_ID;

if (failures.length) {
  console.error("smoke-orchestrator-runtime failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-orchestrator-runtime: ok");