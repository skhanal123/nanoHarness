#!/usr/bin/env node
/** Smoke tests for US-I1 — central tool registry (buildToolset). */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registryModule = pathToFileURL(join(root, "dist/tools/registry.js")).href;

const { buildToolset } = await import(registryModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const readOnly = buildToolset({ profile: "read-only" });
for (const tool of readOnly.tools) {
  assert(tool.source === "builtin", `builtin source on ${tool.name}`);
  assert(tool.qualifiedName === tool.name, `builtin qualifiedName equals name for ${tool.name}`);
  assert(readOnly.byQualifiedName.get(tool.name) === tool, `map entry for ${tool.name}`);
}
assert(readOnly.tools.length === readOnly.byQualifiedName.size, "map size matches tool list");

const forbidden = new Set(["write", "edit", "mkdir", "bash"]);
const readOnlyNames = new Set(readOnly.tools.map((t) => t.name));
for (const name of forbidden) {
  assert(!readOnlyNames.has(name), `read-only registry excludes ${name}`);
}

const noBash = buildToolset({ profile: "full", noBash: true });
assert(!noBash.tools.some((t) => t.name === "bash"), "noBash removes bash from full");
assert(noBash.tools.some((t) => t.name === "write"), "noBash keeps write tools");

const mockMcp = {
  name: "mcp__fixture__ping",
  qualifiedName: "mcp__fixture__ping",
  source: "mcp",
  kind: "read",
  description: "test",
  parameters: { type: "object", properties: {} },
  execute: async () => "pong",
};

const withExt = buildToolset({ profile: "read-only", extensions: [mockMcp] });
assert(
  withExt.tools.some((t) => t.qualifiedName === "mcp__fixture__ping"),
  "extensions merge into tool list",
);
assert(withExt.byQualifiedName.get("mcp__fixture__ping") === mockMcp, "map includes MCP tool");

let threwOnDuplicate = false;
try {
  buildToolset({
    profile: "read-only",
    extensions: [
      mockMcp,
      { ...mockMcp, description: "dup", execute: async () => "x" },
    ],
  });
} catch (e) {
  threwOnDuplicate = e instanceof Error && e.message.includes("duplicate qualified");
}
assert(threwOnDuplicate, "rejects duplicate qualified names");

if (failures.length) {
  console.error("smoke-registry failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-registry: ok");
