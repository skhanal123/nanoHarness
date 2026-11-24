#!/usr/bin/env node
/** Smoke tests for US-I2 / US-I3 — workspace + user MCP config (US-I12: smoke-mcp-fixture.mjs). */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(root, "..");
const sessionModule = pathToFileURL(join(repoRoot, "dist/mcp/session.js")).href;
const configModule = pathToFileURL(join(repoRoot, "dist/mcp/config.js")).href;
const pathsModule = pathToFileURL(join(repoRoot, "dist/mcp/paths.js")).href;
const { openMcpSession } = await import(sessionModule);
const {
  resolveProjectMcpConfig,
  resolveMcpConfig,
  mergeMcpConfigs,
  parseMcpConfigJson,
} = await import(configModule);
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
assert(full.childPids.length > 0, "MCP host records child PIDs");
for (const pid of full.childPids) {
  process.kill(pid, 0);
}
await full.shutdown();
for (const pid of full.childPids) {
  assert.throws(
    () => process.kill(pid, 0),
    (e) => e?.code === "ESRCH" || e?.code === "EPERM",
    "MCP child exits after shutdown (US-I11)",
  );
}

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

const emptyWs = await mkdtemp(join(tmpdir(), "nhr-mcp-user-only-"));
const userMcpFile = join(tmpdir(), `nhr-user-mcp-${process.pid}.json`);
await writeFile(userMcpFile, JSON.stringify(fixtureConfig));
const prevUserMcp = process.env.NHR_USER_MCP_CONFIG;
process.env.NHR_USER_MCP_CONFIG = userMcpFile;
try {
  const userOnly = resolveMcpConfig(emptyWs);
  assert.ok(userOnly?.user, "user MCP file is loaded");
  assert.equal(userOnly.serverOrigin.fixture, "user", "user-only server origin");

  const userSession = await openMcpSession({
    workspaceRoot: emptyWs,
    profile: "full",
    noMcp: false,
  });
  assert(
    userSession.extensions.some((t) => t.qualifiedName === "mcp__fixture__ping"),
    "user MCP applies with no project config",
  );
  await userSession.shutdown();

  const shadowNano = join(emptyWs, ...PROJECT_MCP_REL.split(/[/\\]/));
  await mkdir(dirname(shadowNano), { recursive: true });
  await writeFile(
    shadowNano,
    JSON.stringify({
      mcpServers: {
        fixture: {
          command: process.execPath,
          args: [fixtureServer],
        },
      },
    }),
  );
  const merged = resolveMcpConfig(emptyWs);
  assert.equal(merged.serverOrigin.fixture, "project", "project shadows user server name");
} finally {
  if (prevUserMcp === undefined) delete process.env.NHR_USER_MCP_CONFIG;
  else process.env.NHR_USER_MCP_CONFIG = prevUserMcp;
}

assert.deepEqual(
  mergeMcpConfigs(
    { mcpServers: { a: { command: "u" }, shared: { command: "user" } } },
    { mcpServers: { shared: { command: "proj" }, b: { command: "p" } } },
  ),
  {
    mcpServers: {
      a: { command: "u" },
      shared: { command: "proj" },
      b: { command: "p" },
    },
  },
  "merge keeps user-only and project overrides on name clash",
);

const nanoExamplePath = join(repoRoot, ".nano", "mcp", "mcp.json.example");
const nanoExampleText = await readFile(nanoExamplePath, "utf8");
const nanoExampleCfg = parseMcpConfigJson(nanoExampleText, ".nano/mcp/mcp.json.example");
const nanoExampleRoot = JSON.parse(nanoExampleText);
assert.equal(
  nanoExampleCfg.mcpServers["brave-search"]?.command,
  "npx",
  ".nano/mcp/mcp.json.example documents brave-search wiring",
);
assert.ok(
  nanoExampleRoot.optionalMcpServers?.fetch?.command,
  "mcp.json.example documents optional fetch starter (US-L7)",
);
assert.equal(
  Object.keys(nanoExampleCfg.mcpServers).length,
  1,
  "shipped mcpServers enables brave-search only (US-L7)",
);

console.log("smoke-mcp: ok");