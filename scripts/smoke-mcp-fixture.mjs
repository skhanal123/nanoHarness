#!/usr/bin/env node
/**
 * US-I12 — smoke tests for registry + stdio MCP transport using the in-repo fixture server.
 * No external MCP processes or network services; catches regressions in tools/list, tools/call,
 * and buildToolset composition.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(scriptRoot, "..");
const dist = (rel) => pathToFileURL(join(repoRoot, "dist", rel)).href;

const { openMcpSession } = await import(dist("mcp/session.js"));
const { buildToolset } = await import(dist("tools/registry.js"));
const { PROJECT_MCP_REL } = await import(dist("mcp/paths.js"));
const { defaultPolicyEvaluator, resolvePolicyDecision } = await import(dist("agent/policy.js"));

const fixtureServer = join(repoRoot, "fixtures/mcp-fixture-server.mjs");
const fixtureConfig = {
  mcpServers: {
    fixture: {
      command: process.execPath,
      args: [fixtureServer],
    },
  },
};

async function workspaceWithFixture() {
  const tmp = await mkdtemp(join(tmpdir(), "nhr-i12-"));
  const nanoMcpPath = join(tmp, ...PROJECT_MCP_REL.split(/[/\\]/));
  await mkdir(dirname(nanoMcpPath), { recursive: true });
  await writeFile(nanoMcpPath, JSON.stringify(fixtureConfig));
  return tmp;
}

const workspaceRoot = await workspaceWithFixture();

const fullMcp = await openMcpSession({
  workspaceRoot,
  profile: "full",
  noMcp: false,
});

const fullNames = fullMcp.extensions.map((t) => t.qualifiedName).sort();
assert.deepEqual(
  fullNames,
  [
    "mcp__fixture__ping",
    "mcp__fixture__search",
    "mcp__fixture__write_file_hint",
  ],
  "transport tools/list registers all fixture tools (full profile)",
);

const fullToolset = buildToolset({
  profile: "full",
  extensions: fullMcp.extensions,
});

assert.ok(
  fullToolset.tools.some((t) => t.source === "builtin" && t.name === "search"),
  "registry keeps builtin search alongside MCP",
);
assert.ok(
  fullToolset.byQualifiedName.get("mcp__fixture__ping"),
  "registry map includes MCP ping",
);

const pingViaRegistry = fullToolset.byQualifiedName.get("mcp__fixture__ping");
assert.equal(await pingViaRegistry.execute({}), "pong", "tools/call via registry adapter");

const mcpSearchViaRegistry = fullToolset.byQualifiedName.get("mcp__fixture__search");
assert.equal(
  await mcpSearchViaRegistry.execute({ pattern: "x" }),
  "mcp-fixture-search",
  "qualified MCP search executes over stdio",
);

const writeExt = fullMcp.extensions.find(
  (t) => t.qualifiedName === "mcp__fixture__write_file_hint",
);
assert.equal(writeExt?.kind, "write", "fixture write tool mapped to write kind");

const oneShotDeny = await resolvePolicyDecision(
  defaultPolicyEvaluator({
    toolName: writeExt.qualifiedName,
    qualifiedName: writeExt.qualifiedName,
    source: "mcp",
    kind: writeExt.kind,
    arguments: { path: "out.txt" },
    sessionMode: "one-shot",
    trust: false,
  }),
  {
    toolName: writeExt.qualifiedName,
    qualifiedName: writeExt.qualifiedName,
    source: "mcp",
    kind: writeExt.kind,
    arguments: { path: "out.txt" },
    sessionMode: "one-shot",
    trust: false,
  },
  { trust: false },
);
assert.equal(oneShotDeny.resolved, "skip", "one-shot denies mutating MCP without trust");
assert.equal(oneShotDeny.outcome, "denied");

await fullMcp.shutdown();

const readOnlyMcp = await openMcpSession({
  workspaceRoot,
  profile: "read-only",
  noMcp: false,
});
const readOnlyToolset = buildToolset({
  profile: "read-only",
  extensions: readOnlyMcp.extensions,
});
assert.ok(
  readOnlyToolset.byQualifiedName.has("mcp__fixture__ping"),
  "read-only profile keeps read MCP tools",
);
assert.ok(
  !readOnlyToolset.byQualifiedName.has("mcp__fixture__write_file_hint"),
  "read-only profile excludes mutating MCP tools from registry",
);
await readOnlyMcp.shutdown();

const disabledMcp = await openMcpSession({
  workspaceRoot,
  profile: "full",
  noMcp: true,
});
assert.equal(disabledMcp.extensions.length, 0, "--no-mcp skips transport startup");
const noMcpToolset = buildToolset({
  profile: "full",
  extensions: disabledMcp.extensions,
});
assert.ok(
  !noMcpToolset.tools.some((t) => t.source === "mcp"),
  "--no-mcp leaves built-ins only in registry",
);
await disabledMcp.shutdown();

console.log("smoke-mcp-fixture: ok");