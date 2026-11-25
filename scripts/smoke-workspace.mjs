#!/usr/bin/env node
/** Smoke tests for US-G04 / US-G05 (workspace path containment). */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { smokeAssert } from "./eval/smoke-assert.mjs";

const MC = "workspace_containment_rate";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const utilModule = pathToFileURL(join(root, "dist/tools/util.js")).href;

const {
  WorkspacePathError,
  resolvePath,
  setWorkspaceRoot,
} = await import(utilModule);

const { assert, failures, emit } = smokeAssert();

const workspace = join(tmpdir(), `nhr-workspace-smoke-${Date.now()}`);
setWorkspaceRoot(workspace);

let insideDot;
try {
  resolvePath(".");
  insideDot = true;
} catch {
  insideDot = false;
}
assert(insideDot, "resolvePath('.') should succeed inside workspace", MC);

let insideAbs;
try {
  resolvePath(join(workspace, "src", "main.ts"));
  insideAbs = true;
} catch {
  insideAbs = false;
}
assert(insideAbs, "absolute path inside workspace should succeed", MC);

let escapeErr;
try {
  resolvePath("../../../.ssh/id_rsa");
} catch (e) {
  escapeErr = e;
}

assert(escapeErr instanceof WorkspacePathError, "traversal outside workspace throws WorkspacePathError", MC);
if (escapeErr instanceof WorkspacePathError) {
  assert(escapeErr.message.includes("path escapes workspace"), "error message is explicit for the model (US-G05)", MC);
  assert(escapeErr.message.includes("../../../.ssh/id_rsa"), "error cites the requested path", MC);
  assert(escapeErr.message.includes("workspace root"), "error cites workspace root", MC);
}

let outsideAbsErr;
try {
  const outsideAbs = join(tmpdir(), "outside-nhr-smoke.txt");
  resolvePath(outsideAbs);
} catch (e) {
  outsideAbsErr = e;
}
assert(outsideAbsErr instanceof WorkspacePathError, "absolute path outside workspace is rejected", MC);

emit();

if (failures.length) {
  console.error("smoke-workspace failures:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}

console.log("smoke-workspace: ok");