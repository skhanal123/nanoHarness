#!/usr/bin/env node
/** Smoke tests for US-G22–G27 — sandbox-aware bash policy (P1.5). */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { smokeAssert } from "./eval/smoke-assert.mjs";

const PA = "policy_decision_accuracy";
const FC = "fail_closed_rate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const policyModule = pathToFileURL(join(root, "dist/agent/policy.js")).href;
const bashPolicyModule = pathToFileURL(join(root, "dist/agent/bash-policy.js")).href;
const sandboxModule = pathToFileURL(join(root, "dist/sandbox/index.js")).href;
const metaModule = pathToFileURL(join(root, "dist/tools/meta.js")).href;

const { defaultPolicyEvaluator, resolvePolicyDecision } = await import(policyModule);
const {
  defaultBashPolicyFor,
  evaluateShellPolicy,
  setBashPolicyMode,
  setBashSpawnPlanTestHook,
} = await import(bashPolicyModule);
const { setSandboxMode } = await import(sandboxModule);
const { toolKind } = await import(metaModule);

const { assert, failures, emit } = smokeAssert();

assert(defaultBashPolicyFor("full", "auto") === "auto", "default auto for full+auto sandbox", PA);
assert(defaultBashPolicyFor("full", "none") === "prompt", "default prompt for full+none", PA);
assert(defaultBashPolicyFor("workspace", "auto") === "prompt", "default prompt for workspace", PA);

setSandboxMode("none");
setBashPolicyMode("auto");
assert(evaluateShellPolicy("echo hi").action === "prompt", "auto without sandbox → prompt", PA);

setBashSpawnPlanTestHook(() => ({
  file: "/bin/bash",
  args: ["-c", "echo"],
  sandboxed: true,
  backend: "bwrap",
}));
assert(evaluateShellPolicy("npm test", "auto").action === "allow", "auto + sandboxed plan → allow (US-G22)", PA);
setBashSpawnPlanTestHook(null);

setBashPolicyMode("prompt");
assert(evaluateShellPolicy("echo hi", "prompt").action === "prompt", "prompt mode always prompts (US-G24)", PA);

setBashPolicyMode("deny");
assert(evaluateShellPolicy("echo hi", "deny").action === "deny", "deny mode blocks bash (US-G24)", PA);

setBashPolicyMode("auto");
setBashSpawnPlanTestHook(() => ({
  file: "/bin/bash",
  args: ["-c", "echo"],
  sandboxed: true,
  backend: "bwrap",
}));
assert(evaluateShellPolicy("sudo apt", "auto").action === "deny", "hard deny sudo even when sandboxed (US-G25)", PA);
assert(evaluateShellPolicy("curl https://example.com", "auto").action === "deny", "network deny in auto (US-G26)", PA);
setBashSpawnPlanTestHook(null);

const bashReq = {
  toolName: "bash",
  kind: toolKind("bash"),
  arguments: { command: "npm run build" },
  sessionMode: "one-shot",
  trust: false,
};

setBashPolicyMode("auto");
setBashSpawnPlanTestHook(() => ({
  file: "/bin/bash",
  args: ["-c", "npm"],
  sandboxed: true,
  backend: "bwrap",
}));
const oneShotAllow = await resolvePolicyDecision(defaultPolicyEvaluator(bashReq), bashReq, {
  trust: false,
});
assert(oneShotAllow.resolved === "execute", "one-shot auto-allow when sandboxed (US-G22)", PA);
setBashSpawnPlanTestHook(null);

setSandboxMode("none");
setBashPolicyMode("auto");
const oneShotPrompt = defaultPolicyEvaluator(bashReq);
assert(oneShotPrompt.action === "prompt", "one-shot unsandboxed → prompt decision", PA);
const oneShotDeny = await resolvePolicyDecision(oneShotPrompt, bashReq, { trust: false });
assert(oneShotDeny.resolved === "skip" && oneShotDeny.outcome === "denied", "one-shot unsandboxed fails closed (US-G23)", FC);

setBashPolicyMode("prompt");

emit();

if (failures.length) {
  console.error("smoke-bash-policy failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-bash-policy: ok");