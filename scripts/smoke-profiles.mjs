#!/usr/bin/env node
/** Smoke tests for US-G01 (read-only profile exposes no mutating or shell tools). */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { smokeAssert } from "./eval/smoke-assert.mjs";

const PA = "policy_decision_accuracy";
const FC = "fail_closed_rate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "dist/cli.js");
const profilesModule = pathToFileURL(join(root, "dist/tools/profiles.js")).href;

const {
  toolsForProfile,
  PROFILE_NAMES,
  DEFAULT_TOOL_PROFILE,
  withoutBash,
} = await import(profilesModule);

const { assert, failures, emit } = smokeAssert();

const forbiddenInReadOnly = new Set(["write", "edit", "mkdir", "bash"]);
const readOnly = toolsForProfile("read-only");
const readOnlyNames = new Set(readOnly.map((t) => t.name));

for (const name of forbiddenInReadOnly) {
  assert(!readOnlyNames.has(name), `read-only profile must not include ${name}`, PA);
}
assert(
  readOnlyNames.has("read") &&
    readOnlyNames.has("list") &&
    readOnlyNames.has("skill_read"),
  "read-only includes lookup/read tools",
  PA,
);

const workspace = new Set(toolsForProfile("workspace").map((t) => t.name));
assert(workspace.has("write") && !workspace.has("bash"), "workspace has writes, not bash", PA);

const full = new Set(toolsForProfile("full").map((t) => t.name));
assert(full.has("bash"), "full profile includes bash", PA);

assert(DEFAULT_TOOL_PROFILE === "workspace", "default profile is workspace (US-G02)", PA);

const fullNoBash = new Set(withoutBash(toolsForProfile("full")).map((t) => t.name));
assert(!fullNoBash.has("bash") && fullNoBash.has("write"), "--no-bash strips bash from full (US-G03)", PA);

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
}

const help = run(["--help"]);
assert(help.stdout.includes("read-only"), "help documents read-only profile");
assert(help.stdout.includes("--profile"), "help documents --profile flag");
assert(help.stdout.includes("--no-bash"), "help documents --no-bash flag");
assert(help.stdout.includes(`(default: ${DEFAULT_TOOL_PROFILE})`), "help shows workspace as default profile");

const badProfile = run(["--profile", "nope", "-p", "x"]);
assert(badProfile.status === 1, "invalid --profile exits 1", FC);
assert(badProfile.stderr.includes("read-only"), "invalid --profile lists valid names", FC);

assert(PROFILE_NAMES.includes("read-only"), "PROFILE_NAMES includes read-only", PA);

emit();

if (failures.length) {
  console.error("smoke-profiles failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-profiles: ok");