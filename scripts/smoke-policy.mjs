#!/usr/bin/env node
/** Smoke tests for US-G06–G08 / US-I8 / US-I9 — policy gate and one-shot fail-closed. */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { smokeAssert } from "./eval/smoke-assert.mjs";

const PA = "policy_decision_accuracy";
const FC = "fail_closed_rate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const policyModule = pathToFileURL(join(root, "dist/agent/policy.js")).href;
const metaModule = pathToFileURL(join(root, "dist/tools/meta.js")).href;

const { defaultPolicyEvaluator, resolvePolicyDecision } = await import(policyModule);
const { toolKind } = await import(metaModule);

const { assert, failures, emit } = smokeAssert();

const bashReq = {
  toolName: "bash",
  kind: toolKind("bash"),
  arguments: { command: "echo hi" },
  sessionMode: "one-shot",
  trust: false,
};

const readReq = {
  toolName: "read",
  kind: toolKind("read"),
  arguments: { path: "README.md" },
  sessionMode: "one-shot",
  trust: false,
};

assert(defaultPolicyEvaluator(bashReq).action === "prompt", "bash → prompt", PA);
assert(defaultPolicyEvaluator(readReq).action === "allow", "read → allow", PA);

const oneShotDeny = await resolvePolicyDecision(
  defaultPolicyEvaluator(bashReq),
  bashReq,
  { trust: false },
);
assert(oneShotDeny.resolved === "skip" && oneShotDeny.outcome === "denied", "one-shot prompt fails closed", FC);

const withTrust = await resolvePolicyDecision(
  defaultPolicyEvaluator(bashReq),
  { ...bashReq, trust: true },
  { trust: true },
);
assert(withTrust.resolved === "execute", "trust allows prompted shell", PA);

const customDeny = await resolvePolicyDecision(
  { action: "deny", reason: "blocked by rule" },
  readReq,
  { trust: false },
);
assert(customDeny.resolved === "skip" && customDeny.outcome === "denied", "custom deny skips execute", FC);

const replReq = { ...bashReq, sessionMode: "repl" };

const replApproved = await resolvePolicyDecision(
  defaultPolicyEvaluator(bashReq),
  replReq,
  { trust: false, onPrompt: async () => true },
);
assert(replApproved.resolved === "execute", "REPL approval runs bash", PA);

const replRejected = await resolvePolicyDecision(
  defaultPolicyEvaluator(bashReq),
  replReq,
  { trust: false, onPrompt: async () => false },
);
assert(
  replRejected.resolved === "skip" && replRejected.outcome === "skipped",
  "REPL rejection skips bash",
  PA,
);

const replNoHandler = await resolvePolicyDecision(
  defaultPolicyEvaluator(bashReq),
  replReq,
  { trust: false },
);
assert(replNoHandler.resolved === "skip" && replNoHandler.outcome === "denied", "REPL without handler denies", FC);

const mcpWriteReq = {
  toolName: "mcp__fixture__write_file_hint",
  qualifiedName: "mcp__fixture__write_file_hint",
  source: "mcp",
  kind: "write",
  arguments: { path: "x.txt" },
  sessionMode: "repl",
  trust: false,
};

const mcpReadReq = {
  toolName: "mcp__fixture__ping",
  qualifiedName: "mcp__fixture__ping",
  source: "mcp",
  kind: "read",
  arguments: {},
  sessionMode: "repl",
  trust: false,
};

const mcpOpenWorldReq = {
  ...mcpReadReq,
  toolName: "mcp__fixture__fetch",
  mcpOpenWorld: true,
};

assert(defaultPolicyEvaluator(mcpWriteReq).action === "prompt", "mutating MCP → prompt", PA);
assert(defaultPolicyEvaluator(mcpReadReq).action === "allow", "read-only MCP → allow", PA);
assert(defaultPolicyEvaluator(mcpOpenWorldReq).action === "prompt", "open-world MCP → prompt", PA);

const mcpOneShot = { ...mcpWriteReq, sessionMode: "one-shot" };
const mcpOneShotDeny = await resolvePolicyDecision(
  defaultPolicyEvaluator(mcpWriteReq),
  mcpOneShot,
  { trust: false },
);
assert(
  mcpOneShotDeny.resolved === "skip" && mcpOneShotDeny.outcome === "denied",
  "one-shot mutating MCP fails closed (US-I9)",
  FC,
);

const mcpOpenOneShot = { ...mcpOpenWorldReq, sessionMode: "one-shot" };
const mcpOpenOneShotDeny = await resolvePolicyDecision(
  defaultPolicyEvaluator(mcpOpenWorldReq),
  mcpOpenOneShot,
  { trust: false },
);
assert(
  mcpOpenOneShotDeny.resolved === "skip" && mcpOpenOneShotDeny.outcome === "denied",
  "one-shot open-world MCP fails closed (US-I9)",
  FC,
);

const mcpOneShotTrust = await resolvePolicyDecision(
  defaultPolicyEvaluator(mcpWriteReq),
  mcpOneShot,
  { trust: true },
);
assert(mcpOneShotTrust.resolved === "execute", "trust allows prompted MCP in one-shot (US-I9)", PA);

const mcpReplApproved = await resolvePolicyDecision(
  defaultPolicyEvaluator(mcpWriteReq),
  mcpWriteReq,
  { trust: false, onPrompt: async () => true },
);
assert(mcpReplApproved.resolved === "execute", "REPL approval runs mutating MCP", PA);

emit();

if (failures.length) {
  console.error("smoke-policy failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-policy: ok");