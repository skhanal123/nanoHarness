#!/usr/bin/env node
/** Smoke tests for US-I2 — workspace MCP config (.nano/mcp/mcp.json + legacy root). */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(root, "..");
const sessionModule = pathToFileURL(join(repoRoot, "dist/mcp/session.js")).href;
const configModule = pathToFileURL(join(repoRoot, "dist/mcp/config.js")).href;
const pathsModule = pathToFileURL(join(repoRoot, "dist/mcp/paths.js")).href;
const { openMcpSession } = await import(sessionModule);
const { resolveProjectMcpConfig, parseMcpConfigJson } = await import(configModule);
const { PROJECT_MCP_REL } = await import(pathsModule);

const fixtureServer = join(repoRoot, "fixtures/mcp-fixture-server.mjs");

const fixtureConfig = {
  mcpServers: {
    fixture: {
      command: process.execPath,
      args: [fixtureServer],
    },
  },
};

assert.throws(
  () => parseMcpConfigJson("{", "test"),
  /invalid JSON/,
  "invalid JSON is rejected",
);

const tmp = await mkdtemp(join(tmpdir(), "nhr-mcp-"));
const nanoMcpPath = join(tmp, ...PROJECT_MCP_REL.split(/[/\\]/));
await mkdir(dirname(nanoMcpPath), { recursive: true });
await writeFile(nanoMcpPath, JSON.stringify(fixtureConfig));

const resolved = resolveProjectMcpConfig(tmp);
assert.equal(resolved?.source, "nano", "canonical .nano/mcp/mcp.json is preferred");

const full = await openMcpSession({
  workspaceRoot: tmp,
  profile: "full",
  noMcp: false,
});
assert(
  full.extensions.some((t) => t.qualifiedName === "mcp__fixture__ping"),
  "full profile loads MCP ping tool",
);
const ping = full.extensions.find((t) => t.qualifiedName === "mcp__fixture__ping");
assert.equal(await ping.execute({}), "pong", "MCP tool call works");
assert.ok(
  full.servers.some((s) => s.name === "fixture" && s.protocolVersion),
  "MCP client negotiated a protocol version with fixture server",
);
assert(
  full.servers.find((s) => s.name === "fixture")?.protocolEra === "legacy",
  "legacy fixture server uses initialize-era protocol",
);
await full.shutdown();

const readOnly = await openMcpSession({
  workspaceRoot: tmp,
  profile: "read-only",
  noMcp: false,
});
assert(
  readOnly.extensions.some((t) => t.qualifiedName === "mcp__fixture__ping"),
  "read-only keeps read MCP tools",
);
assert(
  !readOnly.extensions.some((t) => t.qualifiedName === "mcp__fixture__write_file_hint"),
  "read-only excludes mutating MCP tools",
);
await readOnly.shutdown();

const disabled = await openMcpSession({
  workspaceRoot: tmp,
  profile: "full",
  noMcp: true,
});
assert.equal(disabled.extensions.length, 0, "--no-mcp skips servers");
await disabled.shutdown();

const legacyTmp = await mkdtemp(join(tmpdir(), "nhr-mcp-legacy-"));
await writeFile(join(legacyTmp, ".mcp.json"), JSON.stringify(fixtureConfig));
const legacyResolved = resolveProjectMcpConfig(legacyTmp);
assert.equal(legacyResolved?.source, "legacy-root", "root .mcp.json fallback works");

const bothTmp = await mkdtemp(join(tmpdir(), "nhr-mcp-both-"));
const bothNano = join(bothTmp, ...PROJECT_MCP_REL.split(/[/\\]/));
await mkdir(dirname(bothNano), { recursive: true });
await writeFile(
  bothNano,
  JSON.stringify({
    mcpServers: {
      fixture: { command: process.execPath, args: [fixtureServer] },
    },
  }),
);
await writeFile(
  join(bothTmp, ".mcp.json"),
  JSON.stringify({ mcpServers: { other: { command: "noop" } } }),
);
const bothResolved = resolveProjectMcpConfig(bothTmp);
assert.equal(bothResolved?.source, "nano", ".nano config wins when both files exist");

console.log("smoke-mcp: ok");