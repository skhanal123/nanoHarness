#!/usr/bin/env node
/** Smoke tests for US-I5 — qualified MCP names in registry and provider transcript. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(root, "..");
const registryModule = pathToFileURL(join(repoRoot, "dist/tools/registry.js")).href;
const sessionModule = pathToFileURL(join(repoRoot, "dist/mcp/session.js")).href;
const transcriptModule = pathToFileURL(join(repoRoot, "dist/tools/transcript-name.js")).href;
const qualifiedModule = pathToFileURL(join(repoRoot, "dist/mcp/qualified.js")).href;
const { buildToolset } = await import(registryModule);
const { openMcpSession } = await import(sessionModule);
const { toolTranscriptName } = await import(transcriptModule);
const { isMcpQualifiedToolName, mcpQualifiedName } = await import(qualifiedModule);
const { PROJECT_MCP_REL } = await import(
  pathToFileURL(join(repoRoot, "dist/mcp/paths.js")).href
);

const fixtureServer = join(repoRoot, "fixtures/mcp-fixture-server.mjs");
const fixtureConfig = {
  mcpServers: {
    fixture: {
      command: process.execPath,
      args: [fixtureServer],
    },
  },
};

assert.equal(
  mcpQualifiedName("github", "search"),
  "mcp__github__search",
  "mcpQualifiedName format",
);
assert.ok(isMcpQualifiedToolName("mcp__fixture__search"), "isMcpQualifiedToolName");
assert.ok(!isMcpQualifiedToolName("search"), "builtin short name is not qualified");

const tmp = await mkdtemp(join(tmpdir(), "nhr-i5-"));
const nanoMcpPath = join(tmp, ...PROJECT_MCP_REL.split(/[/\\]/));
await mkdir(dirname(nanoMcpPath), { recursive: true });
await writeFile(nanoMcpPath, JSON.stringify(fixtureConfig));

const mcp = await openMcpSession({
  workspaceRoot: tmp,
  profile: "read-only",
  noMcp: false,
});

const toolset = buildToolset({
  profile: "read-only",
  extensions: mcp.extensions,
});

const builtinSearch = toolset.tools.find((t) => t.name === "search" && t.source === "builtin");
const mcpSearch = toolset.tools.find((t) => t.qualifiedName === "mcp__fixture__search");
assert.ok(builtinSearch, "builtin search remains registered");
assert.ok(mcpSearch, "MCP search is registered under qualified name");
assert.equal(builtinSearch.name, "search", "builtin keeps short transcript name");
assert.equal(mcpSearch.name, "mcp__fixture__search", "MCP name equals qualifiedName");
assert.equal(mcpSearch.name, mcpSearch.qualifiedName, "provider-facing name is qualified");
assert.equal(
  toolTranscriptName(builtinSearch),
  "search",
  "builtin toolTranscriptName",
);
assert.equal(
  toolTranscriptName(mcpSearch),
  "mcp__fixture__search",
  "MCP toolTranscriptName",
);

for (const ext of mcp.extensions) {
  assert.equal(ext.name, ext.qualifiedName, `extension name matches qualifiedName: ${ext.name}`);
  assert.ok(isMcpQualifiedToolName(ext.name), `extension is qualified: ${ext.name}`);
}

let rejectedShortMcpName = false;
try {
  buildToolset({
    profile: "read-only",
    extensions: [
      {
        name: "search",
        qualifiedName: "search",
        source: "mcp",
        kind: "search",
        description: "bad",
        parameters: { type: "object", properties: {} },
        execute: async () => "x",
      },
    ],
  });
} catch (e) {
  rejectedShortMcpName = e instanceof Error && e.message.includes("qualified transcript name");
}
assert.ok(rejectedShortMcpName, "registry rejects unqualified MCP names");

await mcp.shutdown();
console.log("smoke-qualified-names: ok");