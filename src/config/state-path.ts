import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Directory for `state.db` (Phase H — same family as optional user env file). */
export function userStateDir(): string {
  if (process.platform === "win32") {
    const base = process.env.USERPROFILE ?? homedir();
    return join(base, ".nanoharness");
  }
  return join(homedir(), ".config", "nanoharness");
}

export function stateDbPath(): string {
  const dir = userStateDir();
  mkdirSync(dir, { recursive: true });
  return join(dir, "state.db");
}

/** Shown in help / docs (US-H11). */
export function stateDbPathHint(): string {
  return process.platform === "win32"
    ? "%USERPROFILE%\\.nanoharness\\state.db"
    : "~/.config/nanoharness/state.db";
}
