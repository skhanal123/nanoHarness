#!/usr/bin/env node
/**
 * US-G14: sandboxed bash via WSL on Windows — cannot write outside workspace.
 * Skip when not win32 or when WSL/helpers are unavailable.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function rmQuiet(path) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    /* WSL/bwrap may briefly hold the workspace bind on Windows */
  }
}

if (process.platform !== "win32") {
  console.log("integration-sandbox-wsl: skip (not win32)");
  process.exit(0);
}

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const sandboxUrl = pathToFileURL(join(root, "dist/sandbox/index.js")).href;
const {
  pickWslDevDistro,
  planBashSpawn,
  selectLinuxProbeInWsl,
  setSandboxMode,
} = await import(sandboxUrl);

const distro = pickWslDevDistro();
if (!distro) {
  console.log("integration-sandbox-wsl: skip (no dev WSL distro)");
  process.exit(0);
}

const probe = selectLinuxProbeInWsl(distro.name);
if (!probe) {
  console.log(`integration-sandbox-wsl: skip (no bwrap/landlock in ${distro.name})`);
  process.exit(0);
}

const workspace = mkdtempSync(join(tmpdir(), "nhr-wsl-integ-"));
const outside = mkdtempSync(join(tmpdir(), "nhr-wsl-outside-"));
const escapeTarget = join(outside, "leaked.txt");

setSandboxMode("auto");
const command = `touch "${escapeTarget.replace(/\\/g, "/")}"`;
const plan = planBashSpawn(workspace, "unused", command);
if (!plan.sandboxed) {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
  console.error("integration-sandbox-wsl: expected sandboxed plan but got unsandboxed");
  process.exit(1);
}

writeFileSync(join(workspace, "probe.txt"), "ok", "utf8");
const result = spawnSync(plan.file, plan.args, {
  cwd: workspace,
  encoding: "utf8",
  windowsHide: true,
});

if (existsSync(escapeTarget)) {
  rmQuiet(outside);
  rmQuiet(workspace);
  console.error("integration-sandbox-wsl: sandboxed bash wrote outside workspace");
  process.exit(1);
}

rmQuiet(outside);
rmQuiet(workspace);

if (result.error) {
  console.error("integration-sandbox-wsl: spawn failed", result.error.message);
  process.exit(1);
}

console.log(`integration-sandbox-wsl: ok (${probe.backend} via ${distro.name})`);
