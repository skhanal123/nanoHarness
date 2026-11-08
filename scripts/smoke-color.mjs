#!/usr/bin/env node
/**
 * Smoke tests for US-F4: NO_COLOR, --no-color, and plain theme output.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const cli = join(root, "../dist/cli.js");
const themeMod = await import(pathToFileURL(join(root, "../dist/ui/theme.js")).href);

const { shouldUseColor, createTheme } = themeMod;

const ESC = "\x1b";

function run(args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

assert(
  shouldUseColor({ forcePlain: true }) === false,
  "forcePlain disables color",
);

const savedNoColor = process.env.NO_COLOR;
const savedForce = process.env.FORCE_COLOR;
const savedTty = process.stdout.isTTY;

try {
  process.env.NO_COLOR = "1";
  assert(shouldUseColor() === false, "NO_COLOR in process.env disables color");

  delete process.env.NO_COLOR;
  process.env.FORCE_COLOR = "1";
  Object.defineProperty(process.stdout, "isTTY", {
    value: false,
    configurable: true,
  });
  assert(shouldUseColor() === true, "FORCE_COLOR enables color without TTY");

  const plain = createTheme(false);
  const styled = createTheme(true);
  assert(
    !plain.userLabel("You:").includes(ESC),
    "plain theme has no ANSI in userLabel",
  );
  assert(
    styled.userLabel("You:").includes(ESC),
    "styled theme uses ANSI in userLabel",
  );
} finally {
  if (savedNoColor === undefined) delete process.env.NO_COLOR;
  else process.env.NO_COLOR = savedNoColor;
  if (savedForce === undefined) delete process.env.FORCE_COLOR;
  else process.env.FORCE_COLOR = savedForce;
  Object.defineProperty(process.stdout, "isTTY", {
    value: savedTty,
    configurable: true,
  });
}

const help = run(["--help"], { NO_COLOR: "1" });
assert(help.stdout.includes("--no-color"), "help documents --no-color");
assert(help.stdout.includes("NO_COLOR"), "help documents NO_COLOR");

const noColorFlag = run(["--no-color", "--help"], { NO_COLOR: "1" });
assert(noColorFlag.status === 0, "--no-color does not break --help");

if (failures.length) {
  console.error("smoke-color failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-color: ok");
