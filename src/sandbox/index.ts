import { buildBwrapArgv, buildLandlockArgv } from "./linux.ts";
import { probeLinuxHelpers } from "./probe.ts";
import type { SandboxBackend, SandboxMode, SandboxProbe } from "./types.ts";
import {
  buildWslArgv,
  pickWslDevDistro,
  selectLinuxProbeInWsl,
  winPathForWslpathArg,
  winPathToWsl,
} from "./wsl.ts";
import { wrapCommandForWslSandbox } from "./wsl-chore.ts";

export type { SandboxBackend, SandboxMode, SandboxProbe } from "./types.ts";
export { buildBwrapArgv, buildLandlockArgv } from "./linux.ts";
export { probeLinuxHelpers, resetProbeCacheForTests } from "./probe.ts";
export {
  buildWslArgv,
  isWslDistroResponsive,
  listWslDistros,
  parseWslListOutput,
  pickWslDevDistro,
  probeLinuxHelpersInWsl,
  resetWslProbeCacheForTests,
  selectLinuxProbeInWsl,
  winPathForWslpathArg,
  winPathToWsl,
} from "./wsl.ts";
export {
  buildWslHostToolchainPreamble,
  hostNodeWinDir,
  hostPathDirsForWslChore,
  mapHostDirsToWsl,
  wrapCommandForWslSandbox,
} from "./wsl-chore.ts";

let sandboxMode: SandboxMode = "none";
let warnedNoSandbox = false;
let notedSandboxActive = false;

export function getSandboxMode(): SandboxMode {
  return sandboxMode;
}

export function setSandboxMode(mode: SandboxMode): void {
  sandboxMode = mode;
  warnedNoSandbox = false;
  notedSandboxActive = false;
}

function warnNoSandbox(message: string): void {
  if (warnedNoSandbox) return;
  warnedNoSandbox = true;
  console.error(message);
}

/** One-line stderr when a kernel sandbox actually wraps bash (first use per session). */
export function noteSandboxActive(plan: BashSpawnPlan): void {
  if (!plan.sandboxed || !plan.backend || notedSandboxActive) return;
  notedSandboxActive = true;
  const via = plan.viaWsl ? ", WSL" : "";
  console.error(`nhr: bash sandbox on (${plan.backend}${via}, workspace only).`);
}

/** Pick bwrap when both are available (plan: bwrap → landlock fallback). */
export function selectLinuxProbe(): SandboxProbe | null {
  const { bwrap, landlock } = probeLinuxHelpers();
  if (bwrap) return { backend: "bwrap", executable: bwrap };
  if (landlock) return { backend: "landlock", executable: landlock };
  return null;
}

export type BashSpawnPlan = {
  file: string;
  args: string[];
  sandboxed: boolean;
  backend?: SandboxBackend;
  viaWsl?: boolean;
};

function planLinuxSandbox(workspace: string, bashExecutable: string, command: string): BashSpawnPlan {
  const inner = [bashExecutable, "-c", command];
  const probe = selectLinuxProbe();
  if (!probe) {
    warnNoSandbox(
      "nhr: --sandbox auto but neither bwrap nor landlock-run was found; running bash without kernel sandbox.",
    );
    return { file: bashExecutable, args: ["-c", command], sandboxed: false };
  }

  const argv =
    probe.backend === "bwrap"
      ? buildBwrapArgv(probe.executable, workspace, inner)
      : buildLandlockArgv(probe.executable, workspace, inner);

  return {
    file: argv[0],
    args: argv.slice(1),
    sandboxed: true,
    backend: probe.backend,
  };
}

function planWin32Sandbox(bashExecutable: string, command: string, workspace: string): BashSpawnPlan {
  const distro = pickWslDevDistro();
  if (!distro) {
    warnNoSandbox(
      "nhr: --sandbox auto|wsl but no suitable WSL2 distro was found (install Ubuntu, etc.); running Git Bash without kernel sandbox.",
    );
    return { file: bashExecutable, args: ["-c", command], sandboxed: false };
  }

  const wslWorkspace = winPathToWsl(distro.name, workspace);
  if (!wslWorkspace) {
    warnNoSandbox(
      `nhr: --sandbox auto|wsl but could not map workspace into WSL (${distro.name}); running Git Bash without kernel sandbox.`,
    );
    return { file: bashExecutable, args: ["-c", command], sandboxed: false };
  }

  const probe = selectLinuxProbeInWsl(distro.name);
  if (!probe) {
    warnNoSandbox(
      `nhr: --sandbox auto|wsl but neither bwrap nor landlock-run is installed in WSL (${distro.name}); running Git Bash without kernel sandbox.`,
    );
    return { file: bashExecutable, args: ["-c", command], sandboxed: false };
  }

  const wslCommand = wrapCommandForWslSandbox(distro.name, command);
  if (!wslCommand) {
    warnNoSandbox(
      `nhr: --sandbox auto|wsl but could not map Windows Node into WSL (${distro.name}); running Git Bash without kernel sandbox.`,
    );
    return { file: bashExecutable, args: ["-c", command], sandboxed: false };
  }

  const linuxBash = "/bin/bash";
  const linuxInner = [linuxBash, "-c", wslCommand];
  const wrapped =
    probe.backend === "bwrap"
      ? buildBwrapArgv(probe.executable, wslWorkspace, linuxInner)
      : buildLandlockArgv(probe.executable, wslWorkspace, linuxInner);

  return {
    file: "wsl.exe",
    args: buildWslArgv(distro.name, wrapped),
    sandboxed: true,
    backend: probe.backend,
    viaWsl: true,
  };
}

/**
 * Resolve how to spawn bash for the current platform and sandbox mode.
 * On Linux with --sandbox auto, wrap bash when a helper is available.
 * On Windows with --sandbox auto|wsl, run the same wrapper inside WSL when possible.
 */
export function planBashSpawn(
  workspace: string,
  bashExecutable: string,
  command: string,
): BashSpawnPlan {
  const unsandboxed = { file: bashExecutable, args: ["-c", command], sandboxed: false as const };

  if (sandboxMode === "none") {
    return unsandboxed;
  }

  const useWslTransport = process.platform === "win32" && (sandboxMode === "auto" || sandboxMode === "wsl");
  if (useWslTransport) {
    return planWin32Sandbox(bashExecutable, command, workspace);
  }

  if (process.platform === "linux" && (sandboxMode === "auto" || sandboxMode === "wsl")) {
    return planLinuxSandbox(workspace, bashExecutable, command);
  }

  if (sandboxMode === "auto" || sandboxMode === "wsl") {
    warnNoSandbox(
      `nhr: --sandbox ${sandboxMode} but kernel sandbox is only available on Linux and Windows (via WSL); running bash without kernel sandbox.`,
    );
  }

  return unsandboxed;
}
