import { spawnSync } from "node:child_process";

const EXIT_ECHO_SUFFIX = /[;&]\s*echo\s+EXIT:\$\?\s*$/;

/**
 * When a chore ends with `echo EXIT:$?`, the outer bash process exits 0 (echo succeeds)
 * even if an earlier command failed. Wrap so the subprocess exit matches the chore exit.
 * No-op if the pattern is absent.
 */
export function preserveChoreExitInBashCommand(command: string): string {
  const trimmed = command.trimEnd();
  if (!EXIT_ECHO_SUFFIX.test(trimmed)) return command;
  const body = trimmed.replace(EXIT_ECHO_SUFFIX, "").trimEnd();
  if (!body) return command;
  return `{ ${body}; __nhr_ec=$?; echo EXIT:$__nhr_ec; exit $__nhr_ec; }`;
}

/** Prepend pipefail when supported; apply chore exit preservation for L4-style prompts. */
export function finalizeBashCommand(command: string): string {
  const preserved = preserveChoreExitInBashCommand(command);
  return `set -o pipefail 2>/dev/null; ${preserved}`;
}

export function normalizeSpawnExitCode(code: number | null): number {
  if (code === null) return 1;
  return code;
}

/** Ground-truth exit for a chore run from PowerShell (`$LASTEXITCODE`). */
export function powershellChoreExit(cwd: string, powershellBody: string): number | null {
  if (process.platform !== "win32") return null;
  const script = `${powershellBody}; exit $LASTEXITCODE`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
  return result.status;
}