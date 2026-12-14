#!/usr/bin/env node
/** Smoke tests for shell child env sanitization). */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const redactUrl = pathToFileURL(join(root, "dist/config/redact.js")).href;
const bashEnvUrl = pathToFileURL(join(root, "dist/tools/bash-env.js")).href;
const bashUrl = pathToFileURL(join(root, "dist/tools/bash.js")).href;

const { isSensitiveEnvKey } = await import(redactUrl);
const { envForBashChild } = await import(bashEnvUrl);
const { findBash } = await import(bashUrl);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

assert(isSensitiveEnvKey("DEEPSEEK_API_KEY"), "provider key is sensitive");
assert(isSensitiveEnvKey("MY_CUSTOM_TOKEN"), "TOKEN suffix heuristic");
assert(!isSensitiveEnvKey("PATH"), "PATH is not sensitive");
assert(!isSensitiveEnvKey("HOME"), "HOME is not sensitive");

const secret = "nhr-smoke-secret-value-12345678";
const prev = process.env.NHR_SMOKE_TEST_API_KEY;
process.env.NHR_SMOKE_TEST_API_KEY = secret;

const childEnv = envForBashChild();
assert(childEnv.NHR_SMOKE_TEST_API_KEY === undefined, "sanitized env omits API_KEY");

if (prev === undefined) delete process.env.NHR_SMOKE_TEST_API_KEY;
else process.env.NHR_SMOKE_TEST_API_KEY = prev;

const bash = findBash();
const workspace = root;
const out = await new Promise((resolve, reject) => {
  const probeSecret = "nhr-probe-inherited-secret-abcdefgh";
  process.env.NHR_PROBE_INHERIT_KEY = probeSecret;
  const env = envForBashChild();
  const child = spawn(bash, ["-c", 'printf "%s" "$NHR_PROBE_INHERIT_KEY"'], {
    cwd: workspace,
    env,
    windowsHide: true,
  });
  let text = "";
  child.stdout.on("data", (d) => (text += d));
  child.stderr.on("data", (d) => (text += d));
  child.on("error", reject);
  child.on("close", () => {
    delete process.env.NHR_PROBE_INHERIT_KEY;
    resolve(text);
  });
});

assert(out === "", "bash child does not see stripped API key env");

if (failures.length) {
  console.error("smoke-shell-env failures:");
  for (const f of failures) console.error(" -", f);
  process.exit(1);
}

console.log("smoke-shell-env: ok");
