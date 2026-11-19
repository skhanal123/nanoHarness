#!/usr/bin/env node
/**
 * Smoke tests for US-F2 (one-shot `nhr -p`) and US-F5 (non-TTY without -p fails fast).
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "../dist/cli.js");

function run(args, input = undefined) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    input,
    env: { ...process.env, NO_COLOR: "1" },
  });
}

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const version = run(["--version"]);
assert(version.status === 0, "--version exits 0");
assert(version.stdout.trim() === "1.0.0", "--version prints package version");

const help = run(["--help"]);
assert(help.status === 0, "--help exits 0");
assert(help.stdout.includes('nhr -p "'), "help documents one-shot -p");
assert(help.stdout.includes("/exit"), "help documents interactive exit controls");
assert(help.stdout.includes("/clear"), "help documents /clear");
assert(help.stdout.includes("--trust"), "help documents --trust for one-shot");
assert(
  help.stdout.includes("open-network MCP") || help.stdout.includes("mutating MCP"),
  "help documents one-shot MCP policy (US-I9)",
);

const trustNoPrompt = run(["--trust"]);
assert(trustNoPrompt.status === 1, "--trust without -p exits 1");
assert(
  trustNoPrompt.stderr.includes("one-shot"),
  "--trust without -p explains one-shot requirement",
);

const noPromptPipe = run([], "");
assert(noPromptPipe.status === 1, "piped stdin without -p exits 1");
assert(
  noPromptPipe.stderr.includes('nhr -p "'),
  "piped stdin without -p mentions -p",
);

const withPromptPipe = run(["-p", "hello"], "");
assert(
  !withPromptPipe.stderr.includes("stdin is not interactive"),
  "-p on piped stdin does not trigger non-TTY guard",
);
assert(
  !withPromptPipe.stdout.includes("nanoHarness interactive"),
  "-p does not start interactive REPL",
);

const longPrompt = run(["--prompt", "hello"], "");
assert(
  !longPrompt.stderr.includes("stdin is not interactive"),
  "--prompt long flag uses one-shot path",
);

if (failures.length) {
  console.error("smoke-one-shot failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-one-shot: ok");
