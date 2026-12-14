import { dirname } from "node:path";
import { envForShellChild } from "../config/redact.ts";

/** `C:\foo\bar` → `/c/foo/bar` for Git Bash PATH entries. */
export function winDirToGitBashPath(winPath: string): string {
  const withForward = winPath.replace(/\\/g, "/");
  const driveWithRest = /^([A-Za-z]):\/(.*)$/.exec(withForward);
  if (driveWithRest) {
    const rest = driveWithRest[2] ?? "";
    return rest ? `/${driveWithRest[1].toLowerCase()}/${rest}` : `/${driveWithRest[1].toLowerCase()}`;
  }
  if (/^[A-Za-z]:$/.test(withForward)) return `/${withForward[0].toLowerCase()}`;
  return withForward;
}

function pathSegments(pathValue: string): string[] {
  return pathValue.split(/[:;]/).filter(Boolean);
}

function segmentLooksLikeDir(segment: string, winDir: string): boolean {
  const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const a = norm(segment);
  const b = norm(winDir);
  if (a === b) return true;
  const gitBash = winDirToGitBashPath(winDir);
  return norm(segment) === norm(gitBash);
}

/**
 * Env for Git Bash children on Windows: strip secrets (via {@link envForShellChild}),
 * ensure Node install dir is visible, and set MSYS helpers so `.cmd` shims resolve.
 */
export function envForBashChild(): NodeJS.ProcessEnv {
  const env = envForShellChild();
  if (process.platform !== "win32") return env;

  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const existing = env[pathKey] ?? "";
  const nodeDir = dirname(process.execPath);
  const hasNodeDir = pathSegments(existing).some((seg) => segmentLooksLikeDir(seg, nodeDir));
  if (!hasNodeDir) {
    const gitBashNodeDir = winDirToGitBashPath(nodeDir);
    env[pathKey] = existing ? `${gitBashNodeDir}:${existing}` : gitBashNodeDir;
  }

  if (!env.COMSPEC) {
    env.COMSPEC = process.env.COMSPEC ?? `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\cmd.exe`;
  }
  if (!env.MSYS2_ARG_CONV_EXCL) env.MSYS2_ARG_CONV_EXCL = "*";

  return env;
}