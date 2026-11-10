#!/usr/bin/env node
/** Smoke tests for US-G04 / US-G05 (workspace path containment). */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const utilModule = pathToFileURL(join(root, "dist/tools/util.js")).href;

const {
  WorkspacePathError,
  resolvePath,
  setWorkspaceRoot,
} = await import(utilModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const workspace = join(tmpdir(), `nhr-workspace-smoke-${Date.now()}`);
setWorkspaceRoot(workspace);

try {
  resolvePath(".");
} catch {
  failures.push("resolvePath('.') should succeed inside workspace");
}

try {
  resolvePath(join(workspace, "src", "main.ts"));
} catch {
  failures.push("absolute path inside workspace should succeed");
}

let escapeErr;
try {
  resolvePath("../../../.ssh/id_rsa");
} catch (e) {
  escapeErr = e;
}

assert(escapeErr instanceof WorkspacePathError, "traversal outside workspace throws WorkspacePathError");
if (escapeErr instanceof WorkspacePathError) {
  assert(escapeErr.message.includes("path escapes workspace"), "error message is explicit for the model (US-G05)");
  assert(escapeErr.message.includes("../../../.ssh/id_rsa"), "error cites the requested path");
  assert(escapeErr.message.includes("workspace root"), "error cites workspace root");
}

let outsideAbs;
try {
  outsideAbs = join(tmpdir(), "outside-nhr-smoke.txt");
  resolvePath(outsideAbs);
} catch (e) {
  assert(e instanceof WorkspacePathError, "absolute path outside workspace is rejected");
}

if (failures.length) {
  console.error("smoke-workspace failures:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}

console.log("smoke-workspace: ok");
