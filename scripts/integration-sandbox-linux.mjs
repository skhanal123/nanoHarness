#!/usr/bin/env node
/**
 * Optional integration check (run on Linux or WSL with bwrap installed).
 * Verifies that sandboxed bash cannot write outside the workspace.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (process.platform !== "linux") {
  console.log("integration-sandbox-linux: skip (not linux)");
  process.exit(0);
}

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const sandboxUrl = pathToFileURL(join(root, "dist/sandbox/index.js")).href;
const { planBashSpawn, setSandboxMode, selectLinuxProbe } = await import(sandboxUrl);

const probe = selectLinuxProbe();
if (!probe) {
  console.log("integration-sandbox-linux: skip (no bwrap or landlock-run)");
  process.exit(0);
}

const workspace = mkdtempSync(join(tmpdir(), "nhr-sandbox-integ-"));
const outside = mkdtempSync(join(tmpdir(), "nhr-sandbox-outside-"));
const marker = join(outside, "should-not-exist.txt");

setSandboxMode("auto");

const escapeAttempt = `touch ${JSON.stringify(marker)}`;
const plan = planBashSpawn(workspace, "/bin/bash", escapeAttempt);
if (!plan.sandboxed) {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
  console.error("integration-sandbox-linux: expected sandboxed plan but got unsandboxed");
  process.exit(1);
}

const { spawnSync } = await import("node:child_process");
const result = spawnSync(plan.file, plan.args, { cwd: workspace, encoding: "utf8" });

const escaped = existsSync(marker);
rmSync(workspace, { recursive: true, force: true });
rmSync(outside, { recursive: true, force: true });

if (escaped) {
  console.error("integration-sandbox-linux: sandboxed bash wrote outside workspace");
  process.exit(1);
}

if (result.error) {
  console.error("integration-sandbox-linux: spawn failed", result.error.message);
  process.exit(1);
}

console.log(`integration-sandbox-linux: ok (${probe.backend})`);
