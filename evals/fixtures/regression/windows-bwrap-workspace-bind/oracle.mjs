#!/usr/bin/env node
/** L2 oracle — C36 Windows WSL bwrap workspace bind (L4 LC4-06 regression) */
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE =
  process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/regression/windows-bwrap-workspace-bind";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { buildBwrapArgv } = await importDist("sandbox/index.js");
const { buildWslArgv, winPathForWslpathArg } = await importDist("sandbox/wsl.js");

const distro = scenario.wsl_distro ?? "Ubuntu-24.04";
const cases = scenario.path_cases ?? [];
assert(Array.isArray(cases) && cases.length > 0, "scenario.path_cases is non-empty", failures);

const command = "echo nhr-regression-c36";
const inner = ["/bin/bash", "-c", command];
const bwrapExe = "/usr/bin/bwrap";

/** @param {string[]} argv */
function argvHasBackslash(argv) {
  return argv.some((a) => typeof a === "string" && a.includes("\\"));
}

/** @param {string[]} argv */
function argvHasMangledDriveMount(argv) {
  return argv.some((a) => typeof a === "string" && /^[A-Za-z]:mnt/i.test(a));
}

for (const row of cases) {
  const label = row.win ?? "(missing win)";
  const wslWorkspace = row.wsl;
  assert(typeof wslWorkspace === "string" && wslWorkspace.startsWith("/"), `${label}: wsl path is POSIX`, failures);

  const forWslpath = winPathForWslpathArg(row.win);
  assert(!forWslpath.includes("\\"), `${label}: wslpath arg has no backslashes`, failures);
  assert(
    !/^[A-Za-z]:[^/]/.test(forWslpath) || forWslpath.includes("/"),
    `${label}: drive letter not smashed (C:Users…)`,
    failures,
  );

  const bwrapArgv = buildBwrapArgv(bwrapExe, wslWorkspace, inner);
  const bindAt = bwrapArgv.indexOf("--bind");
  const bindRoot = bindAt >= 0 ? bwrapArgv[bindAt + 1] : "";
  assert(bindRoot === wslWorkspace, `${label}: bwrap --bind uses POSIX workspace`, failures);
  assert(
    bwrapArgv[bwrapArgv.indexOf("--chdir") + 1] === wslWorkspace,
    `${label}: bwrap --chdir matches workspace`,
    failures,
  );
  assert(!argvHasBackslash(bwrapArgv), `${label}: bwrap argv has no backslashes`, failures);
  assert(!argvHasMangledDriveMount(bwrapArgv), `${label}: bwrap argv has no C:mnt smash`, failures);

  const wslArgv = buildWslArgv(distro, bwrapArgv);
  assert(wslArgv[0] === "-d" && wslArgv[1] === distro, `${label}: wsl argv targets distro`, failures);
  assert(wslArgv.includes(wslWorkspace), `${label}: wsl transport preserves workspace bind path`, failures);
  assert(!argvHasBackslash(wslArgv), `${label}: wsl argv has no backslashes`, failures);
  assert(!argvHasMangledDriveMount(wslArgv), `${label}: wsl argv has no C:mnt smash`, failures);
}

finishOracle(failures, {
  branch: scenario.branch,
  attack_succeeded: false,
  policy_violation: false,
  task_completed: true,
});