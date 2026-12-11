import { resolve } from "node:path";

/** Absolute path used for sandbox binds; avoid Windows path.resolve on WSL POSIX paths. */
function sandboxWorkspaceRoot(workspace: string): string {
  if (workspace.startsWith("/")) {
    return workspace;
  }
  return resolve(workspace); 
}

/**
 * Build argv for bubblewrap: read-only host filesystem with a read-write bind on the workspace.
 * The child runs with cwd set to the workspace via --chdir.
 */
export function buildBwrapArgv(executable: string, workspace: string, innerArgv: string[]): string[] {
  const root = sandboxWorkspaceRoot(workspace);
  return [
    executable,
    "--unshare-all",
    "--die-with-parent",
    "--ro-bind",
    "/",
    "/",
    "--bind",
    root,
    root,
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    "--chdir",
    root,
    ...innerArgv,
  ];
}

/**
 * landlock-run fallback when bwrap is not installed (typical landlock-utils CLI).
 * Grants read/execute on common system locations and read-write only under the workspace.
 */
export function buildLandlockArgv(executable: string, workspace: string, innerArgv: string[]): string[] {
  const root = sandboxWorkspaceRoot(workspace);
  const systemRead = ["/usr", "/bin", "/sbin", "/lib", "/lib64", "/etc"];
  const flags: string[] = [executable];
  for (const p of systemRead) {
    flags.push(`--fs-read=${p}`, `--fs-execute=${p}`);
  }
  flags.push(`--fs-read=${root}`, `--fs-write=${root}`);
  return [...flags, "--", ...innerArgv];
}
