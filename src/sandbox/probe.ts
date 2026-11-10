import { execFileSync } from "node:child_process";

function findOnPath(name: string): string | null {
  try {
    const out = execFileSync("sh", ["-c", `command -v ${name} 2>/dev/null`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Detect bwrap or landlock-run on Linux (cached). */
let cached: { bwrap: string | null; landlock: string | null } | undefined;

export function probeLinuxHelpers(): { bwrap: string | null; landlock: string | null } {
  if (process.platform !== "linux") {
    return { bwrap: null, landlock: null };
  }
  cached ??= {
    bwrap: findOnPath("bwrap"),
    landlock: findOnPath("landlock-run"),
  };
  return cached;
}

/** Test hook: reset cached probe between tests. */
export function resetProbeCacheForTests(): void {
  cached = undefined;
}
