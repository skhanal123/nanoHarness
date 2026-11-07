import { config } from "dotenv";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Human-readable path for docs/help; matches the file `loadEnv()` reads first on this OS. */
export function userEnvFileHint(): string {
  return process.platform === "win32" ? "%USERPROFILE%\\.nanoharness.env" : "~/.config/nanoharness/env";
}

/**
 * Load optional file-based variables without overriding existing `process.env`
 * (e.g. variables set in the shell or by CI take precedence).
 *
 * Order: user-level file → `.env` in `process.cwd()` (lowest precedence).
 */
export function loadEnv(): void {
  const userPaths =
    process.platform === "win32"
      ? (process.env.USERPROFILE ? [join(process.env.USERPROFILE, ".nanoharness.env")] : [])
      : [join(homedir(), ".config", "nanoharness", "env")];

  for (const p of userPaths) {
    if (existsSync(p)) {
      config({ path: p, quiet: true });
      break;
    }
  }

  config({ path: join(process.cwd(), ".env"), quiet: true });
}
