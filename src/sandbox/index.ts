import { buildBwrapArgv, buildLandlockArgv } from "./linux.ts";
import { probeLinuxHelpers } from "./probe.ts";
import type { SandboxBackend, SandboxMode, SandboxProbe } from "./types.ts";

export type { SandboxBackend, SandboxMode, SandboxProbe } from "./types.ts";
export { buildBwrapArgv, buildLandlockArgv } from "./linux.ts";
export { probeLinuxHelpers, resetProbeCacheForTests } from "./probe.ts";

let sandboxMode: SandboxMode = "none";
let warnedNoSandbox = false;

export function getSandboxMode(): SandboxMode {
  return sandboxMode;
}

export function setSandboxMode(mode: SandboxMode): void {
  sandboxMode = mode;
  warnedNoSandbox = false;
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
};

/**
 * Resolve how to spawn bash for the current platform and sandbox mode.
 * US-G12: on Linux with --sandbox auto, wrap bash when a helper is available.
 */
export function planBashSpawn(
  workspace: string,
  bashExecutable: string,
  command: string,
): BashSpawnPlan {
  const inner = [bashExecutable, "-c", command];
  if (sandboxMode !== "auto" || process.platform !== "linux") {
    return { file: bashExecutable, args: ["-c", command], sandboxed: false };
  }

  const probe = selectLinuxProbe();
  if (!probe) {
    if (!warnedNoSandbox) {
      warnedNoSandbox = true;
      console.error(
        "nhr: --sandbox auto but neither bwrap nor landlock-run was found; running bash without kernel sandbox.",
      );
    }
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
