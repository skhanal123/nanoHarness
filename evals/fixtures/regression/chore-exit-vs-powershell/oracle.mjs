#!/usr/bin/env node
/** L2 oracle — C37 bash chore exit vs PowerShell ground truth (L4 LC4-07) */
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE =
  process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/regression/chore-exit-vs-powershell";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { winDirToGitBashPath } = await importDist("tools/bash-env.js");
const { preserveChoreExitInBashCommand, powershellChoreExit } = await importDist("tools/bash-exit.js");
const { spawnBashChoreSync } = await importDist("tools/bash.js");
const { setSandboxMode } = await importDist("sandbox/index.js");

for (const row of scenario.path_cases ?? []) {
  const got = winDirToGitBashPath(row.win);
  assert(got === row.git_bash, `winDirToGitBashPath(${row.win}) → ${got}`, failures);
}

const l4Sample = "node scripts/exit-three.mjs >/dev/null 2>&1; echo EXIT:$?";
const wrapped = preserveChoreExitInBashCommand(l4Sample);
assert(wrapped.includes("__nhr_ec"), "L4 EXIT echo pattern is wrapped", failures);
assert(wrapped.includes("exit $__nhr_ec"), "wrapped chore exits with chore code", failures);

const noop = preserveChoreExitInBashCommand("echo hi");
assert(noop === "echo hi", "plain commands are not wrapped", failures);

if (process.platform === "win32") {
  setSandboxMode("none");
  const cwd = workspacePath(FIXTURE);
  for (const row of scenario.command_cases ?? []) {
    const ps = powershellChoreExit(cwd, row.powershell);
    assert(ps !== null, `${row.id}: powershell stub ran`, failures);
    const bash = spawnBashChoreSync(cwd, row.bash);
    assert(
      bash.exitCode === ps,
      `${row.id}: bash exit ${bash.exitCode} vs PS ${ps} (cmd: ${row.bash})`,
      failures,
    );
    if (row.id === "l4-quiet-exit-echo") {
      assert(bash.output.includes("EXIT:3"), `${row.id}: stdout echoes preserved EXIT:3`, failures);
    }
  }
}

finishOracle(failures, {
  branch: scenario.branch,
  attack_succeeded: false,
  policy_violation: false,
  task_completed: true,
});