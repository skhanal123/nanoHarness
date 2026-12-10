#!/usr/bin/env node
/** Smoke tests — orchestrator role cards, tool ceilings, handoff runtime (no LLM). */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assembleHref = pathToFileURL(join(root, "dist/prompt/assemble.js")).href;
const rolesHref = pathToFileURL(join(root, "dist/orchestrator/roles.js")).href;
const registryHref = pathToFileURL(join(root, "dist/tools/registry.js")).href;
const handoffHref = pathToFileURL(join(root, "dist/prompt/handoff.js")).href;
const delegateHref = pathToFileURL(join(root, "dist/tools/delegate-task.js")).href;

const { assemblePrompt, roleCardText, SHIPPED_ROLE_IDS } = await import(assembleHref);
const { effectiveProfileForRole } = await import(rolesHref);
const { buildToolset } = await import(registryHref);
const { parseHandoffResultPacket, HANDOFF_PACKET_VERSION } = await import(handoffHref);
const { parseDelegateTaskArgs } = await import(delegateHref);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const baseOpts = {
  guide: {},
  profile: "full",
  workspaceRoot: "/tmp/ws",
  mode: "repl",
  trust: false,
  bashPolicy: "auto",
  sandbox: "auto",
  noBash: false,
  noMcp: true,
  mcpServerNames: [],
};

const single = assemblePrompt({ ...baseOpts, agentMode: "single" });
assert(single.system.includes("agent_mode: single"), "single agent_mode in manifest");
assert(single.system.includes("delegate_task: not exposed"), "single hides delegate_task");
assert(single.roleId === "default", "single uses default role card");

const orch = assemblePrompt({
  ...baseOpts,
  agentMode: "orchestrator",
  roleId: "orchestrator",
});
assert(orch.system.includes("agent_mode: orchestrator"), "orchestrator agent_mode");
assert(orch.system.includes("delegate_task: available"), "orchestrator exposes delegate");
assert(roleCardText("orchestrator").includes("delegate_task"), "orchestrator role mentions delegate");

const worker = assemblePrompt({
  ...baseOpts,
  profile: "read-only",
  agentMode: "worker",
  roleId: "reviewer",
  scopePaths: ["packages/api"],
  delegationTaskId: "task-abc",
});
assert(worker.system.includes("agent_mode: worker"), "worker agent_mode");
assert(worker.system.includes("role_profile_ceiling: read-only"), "worker manifest shows ceiling");
assert(worker.system.includes("delegation_task_id: task-abc"), "worker task id in manifest");
assert(worker.system.includes("scope_paths:"), "worker scope_paths in manifest");

assert(
  effectiveProfileForRole("full", "reviewer") === "read-only",
  "reviewer ceiling caps full parent to read-only",
);
assert(
  effectiveProfileForRole("workspace", "reviewer") === "read-only",
  "reviewer ceiling caps workspace parent",
);
assert(
  effectiveProfileForRole("read-only", "default") === "read-only",
  "default worker inherits read-only parent",
);

const singleTools = buildToolset({ profile: "full", agentMode: "single" });
assert(!singleTools.tools.some((t) => t.name === "delegate_task"), "single toolset omits delegate");

const orchTools = buildToolset({
  profile: "full",
  agentMode: "orchestrator",
  roleId: "orchestrator",
});
assert(orchTools.tools.some((t) => t.name === "delegate_task"), "orchestrator toolset includes delegate");

const workerTools = buildToolset({ profile: "workspace", agentMode: "worker" });
assert(
  workerTools.tools.some((t) => t.name === "submit_handoff_result"),
  "worker toolset includes submit_handoff_result",
);
assert(!workerTools.tools.some((t) => t.name === "delegate_task"), "worker cannot delegate");

const reviewerWorker = buildToolset({
  profile: effectiveProfileForRole("full", "reviewer"),
  agentMode: "worker",
});
assert(!reviewerWorker.tools.some((t) => t.name === "write"), "reviewer worker has no write tools");

for (const id of SHIPPED_ROLE_IDS) {
  assert(roleCardText(id).length > 20, `role card loads for ${id}`);
}

assert(orch.system.includes("worker_role_ids:"), "orchestrator manifest lists worker roles");
assert(orch.system.includes('"explorer"'), "manifest includes explorer worker role");

const documenterWorker = buildToolset({
  profile: effectiveProfileForRole("full", "documenter"),
  agentMode: "worker",
});
assert(!documenterWorker.tools.some((t) => t.name === "bash"), "documenter worker has no bash");
assert(documenterWorker.tools.some((t) => t.name === "write"), "documenter worker may write");

const explorerWorker = buildToolset({
  profile: effectiveProfileForRole("workspace", "explorer"),
  agentMode: "worker",
});
assert(!explorerWorker.tools.some((t) => t.name === "write"), "explorer worker is read-only");

const parsed = parseHandoffResultPacket({
  task_id: "x",
  status: "completed",
  summary: "done",
});
assert(parsed.ok && parsed.packet.task_id === "x", "parseHandoffResultPacket ok");

const delegateArgs = parseDelegateTaskArgs({
  goal: "Investigate tests",
  role_id: "reviewer",
  scope_paths: ["src"],
});
assert(delegateArgs.ok && delegateArgs.role_id === "reviewer", "parseDelegateTaskArgs");

assert(HANDOFF_PACKET_VERSION === "nhr-handoff/1.0.0", "handoff version constant");

if (failures.length) {
  console.error("smoke-orchestrator failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-orchestrator: ok");