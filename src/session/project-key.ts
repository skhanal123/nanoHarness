import { createHash } from "node:crypto";
import { resolve } from "node:path";

const MAX_SESSIONS_PER_PROJECT = 5;

export { MAX_SESSIONS_PER_PROJECT };

/** Stable project id from normalized workspace root (not raw cwd at first prompt). */
export function projectKeyFromWorkspace(workspaceRoot: string): string {
  const normalized = resolve(workspaceRoot);
  const stable =
    process.platform === "win32" ? normalized.toLowerCase() : normalized;
  return createHash("sha256").update(stable, "utf8").digest("hex").slice(0, 32);
}
