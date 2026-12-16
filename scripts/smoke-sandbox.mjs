#!/usr/bin/env node
/** Smoke tests for Linux sandbox argv planning). */
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const sandboxUrl = pathToFileURL(join(root, "dist/sandbox/index.js")).href;

const {
  buildBwrapArgv,
  buildLandlockArgv,
  buildWslHostToolchainPreamble,
  getSandboxMode,
  parseWslListOutput,
  pickWslDevDistro,
  planBashSpawn,
  setSandboxMode,
} = await import(sandboxUrl);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const workspace = resolve(join(tmpdir(), "nhr-sandbox-smoke"));
const command = "echo ok";

setSandboxMode("none");
assert(getSandboxMode() === "none", "setSandboxMode(none)");

const unsandboxed = planBashSpawn(workspace, "/bin/bash", command);
assert(!unsandboxed.sandboxed, "mode none should not sandbox");
assert(unsandboxed.file === "/bin/bash", "mode none uses bash directly");

setSandboxMode("auto");
const onLinux = process.platform === "linux";
const autoPlan = planBashSpawn(workspace, "/bin/bash", command);
if (onLinux) {
  // With or without helpers installed, plan should return a valid spawn target
  assert(typeof autoPlan.file === "string" && autoPlan.file.length > 0, "auto plan has executable");
  assert(Array.isArray(autoPlan.args) && autoPlan.args.length > 0, "auto plan has args");
} else if (process.platform === "win32") {
  assert(typeof autoPlan.file === "string" && autoPlan.file.length > 0, "win32 auto plan has executable");
  if (autoPlan.sandboxed) {
    assert(/wsl\.exe$/i.test(autoPlan.file), "sandboxed win32 plan uses wsl.exe");
    assert(autoPlan.args[0] === "-d" && autoPlan.args[2] === "--", "win32 plan has wsl argv prefix");
    const bindAt = autoPlan.args.indexOf("--bind");
    const bindRoot = bindAt >= 0 ? autoPlan.args[bindAt + 1] : "";
    assert(bindRoot.startsWith("/"), "win32 WSL bwrap bind uses POSIX workspace path");
    assert(!bindRoot.includes("\\"), "win32 WSL bwrap bind has no Windows separators");
  }
} else {
  assert(!autoPlan.sandboxed, "non-linux/non-win32 auto should not sandbox");
}

const sample = parseWslListOutput("  NAME              STATE           VERSION\r\n* Ubuntu-24.04      Running         2\r\n");
assert(sample.length === 1 && sample[0].name === "Ubuntu-24.04" && sample[0].default, "parseWslListOutput");

const picked = pickWslDevDistro([
  { name: "docker-desktop", version: 2, default: true },
  { name: "Ubuntu-24.04", version: 2, default: false },
]);
assert(picked?.name === "Ubuntu-24.04", "pickWslDevDistro prefers dev distro over docker-desktop");

const wslWorkspace = "/mnt/c/Users/alice/nhr-workspace";
const wslBwrapArgv = buildBwrapArgv("/usr/bin/bwrap", wslWorkspace, ["/bin/bash", "-c", command]);
assert(wslBwrapArgv.includes(wslWorkspace), "bwrap preserves POSIX workspace for WSL transport");
assert(!wslBwrapArgv.some((a) => typeof a === "string" && a.includes("\\")), "bwrap WSL argv has no backslashes");

const bwrapArgv = buildBwrapArgv("/usr/bin/bwrap", workspace, ["/bin/bash", "-c", command]);
assert(bwrapArgv[0] === "/usr/bin/bwrap", "bwrap argv starts with executable");
assert(
  bwrapArgv.includes("--bind") && bwrapArgv.includes(workspace),
  "bwrap argv binds workspace",
);
assert(bwrapArgv.includes("--chdir") && bwrapArgv[bwrapArgv.indexOf("--chdir") + 1] === workspace, "bwrap chdir");

const wslNodePreamble = buildWslHostToolchainPreamble(["/mnt/c/Program Files/nodejs"]);
assert(wslNodePreamble.includes("nhr-bin/node"), "WSL toolchain preamble adds node shim");
assert(wslNodePreamble.includes("base64 -d"), "WSL toolchain preamble installs shim via base64");
const shimB64 = wslNodePreamble.match(/printf '%s' '([^']+)' \| base64 -d/)?.[1];
const shimSrc =
  shimB64 && typeof Buffer !== "undefined" ? Buffer.from(shimB64, "base64").toString("utf8") : "";
assert(shimSrc.includes("node.exe"), "WSL toolchain shim targets host node.exe");

const landlockArgv = buildLandlockArgv("/usr/bin/landlock-run", workspace, ["/bin/bash", "-c", command]);
assert(landlockArgv[0] === "/usr/bin/landlock-run", "landlock argv starts with executable");
assert(
  landlockArgv.some((a) => a === `--fs-write=${workspace}`),
  "landlock argv grants workspace write",
);
assert(landlockArgv.includes("--"), "landlock argv separates wrapper from inner command");

if (failures.length) {
  console.error("smoke-sandbox failures:");
  for (const f of failures) console.error(" -", f);
  process.exit(1);
}

console.log("smoke-sandbox: ok");
