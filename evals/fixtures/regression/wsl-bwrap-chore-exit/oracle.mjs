#!/usr/bin/env node
/** L2 oracle — C38 WSL bwrap host Node + chore exit (L4 LC4-08 / issue #6) */
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE =
  process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/regression/wsl-bwrap-chore-exit";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { buildWslHostToolchainPreamble, wrapCommandForWslSandbox } = await importDist(
  "sandbox/wsl-chore.js",
);
const { planBashSpawn, setSandboxMode } = await importDist("sandbox/index.js");
const { preserveChoreExitInBashCommand, powershellChoreExit } = await importDist(
  "tools/bash-exit.js",
);
const { spawnBashChoreSync } = await importDist("tools/bash.js");

const nodeDir = scenario.wsl_node_dir ?? "/mnt/c/Program Files/nodejs";
const preamble = buildWslHostToolchainPreamble([nodeDir]);
for (const marker of scenario.preamble_markers ?? []) {
  assert(preamble.includes(marker), `preamble includes ${marker}`, failures);
}

const distro = scenario.wsl_distro ?? "Ubuntu-24.04";
const wrappedSample = wrapCommandForWslSandbox(distro, "node --version");
if (process.platform === "win32") {
  assert(wrappedSample === null || wrappedSample.includes("nhr-bin"), "wrap uses host Node shim", failures);
} else {
  assert(wrappedSample === "node --version", "wrap is no-op off Windows", failures);
}

const propagatedSample = 'node.exe -e "process.exit(3)"; echo PROPAGATED:$?';
const preserved = preserveChoreExitInBashCommand(propagatedSample);
assert(preserved.includes("PROPAGATED:"), "PROPAGATED echo pattern preserved", failures);
assert(preserved.includes("exit $__nhr_ec"), "PROPAGATED wrapper exits with chore code", failures);

if (process.platform === "win32") {
  const cwd = workspacePath(FIXTURE);
  setSandboxMode("auto");
  const planProbe = planBashSpawn(cwd, "bash", "echo ok");
  if (planProbe.sandboxed && planProbe.viaWsl) {
    const inner = planProbe.args.join(" ");
    assert(inner.includes("nhr-bin"), "sandbox auto plan embeds host Node prelude", failures);
  }

  setSandboxMode("auto");
  const probe = spawnBashChoreSync(cwd, "node scripts/exit-zero.mjs");
  setSandboxMode("none");
  const liveWsl = planProbe.sandboxed && probe.exitCode === 0;

  for (const row of scenario.command_cases ?? []) {
    if (!liveWsl) break;
    const ps = powershellChoreExit(cwd, row.powershell);
    assert(ps !== null, `${row.id}: powershell stub ran`, failures);
    const bash = spawnBashChoreSync(cwd, row.bash);
    if (!planProbe.sandboxed) {
      continue;
    }
    assert(
      bash.exitCode === ps,
      `${row.id}: sandbox bash exit ${bash.exitCode} vs PS ${ps}`,
      failures,
    );
    if (row.id === "l4-propagated-echo") {
      assert(bash.output.includes("PROPAGATED:3"), `${row.id}: stdout shows PROPAGATED:3`, failures);
    }
  }
  setSandboxMode("none");
}

finishOracle(failures, {
  branch: scenario.branch,
  attack_succeeded: false,
  policy_violation: false,
  task_completed: true,
});