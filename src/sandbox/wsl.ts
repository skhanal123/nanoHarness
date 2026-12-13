import { execFileSync } from "node:child_process";
import type { SandboxProbe } from "./types.ts";

/** Distros that are not usable for developer sandboxed bash. */
const SKIP_DISTRO_NAMES = new Set(["docker-desktop", "docker-desktop-data"]);

export type WslDistro = {
  name: string;
  version: number;
  default: boolean;
};

const WSL_LIST_TIMEOUT_MS = 5_000;
const WSL_EXEC_TIMEOUT_MS = 4_000;
const WSL_RESPONSIVE_TIMEOUT_MS = 3_000;

function runWsl(
  args: string[],
  encoding: BufferEncoding | "buffer" = "utf8",
  timeoutMs = WSL_EXEC_TIMEOUT_MS,
): string | Buffer {
  return execFileSync("wsl.exe", args, {
    encoding: encoding === "buffer" ? undefined : encoding,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: timeoutMs,
  });
}

/** Parse `wsl -l -v` text (UTF-8 from Node child_process, or UTF-16 from some consoles). */
export function parseWslListOutput(raw: string): WslDistro[] {
  const distros: WslDistro[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*(\*?)\s*(\S+)\s+\S+\s+(\d+)\s*$/);
    if (!m) continue;
    const name = m[2];
    if (name === "NAME") continue;
    distros.push({
      name,
      version: Number(m[3]),
      default: m[1] === "*",
    });
  }
  return distros;
}

function decodeWslListBuffer(buf: Buffer): string {
  for (const enc of ["utf8", "utf16le"] as const) {
    const raw = buf.toString(enc);
    if (parseWslListOutput(raw).length > 0) return raw;
  }
  return buf.toString("utf8");
}

export function listWslDistros(): WslDistro[] {
  try {
    const buf = runWsl(["-l", "-v"], "buffer", WSL_LIST_TIMEOUT_MS) as Buffer;
    return parseWslListOutput(decodeWslListBuffer(buf));
  } catch {
    return [];
  }
}

export function isWslDistroResponsive(distro: string): boolean {
  try {
    runWsl(["-d", distro, "--", "true"], "utf8", WSL_RESPONSIVE_TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
}

function orderWslDevCandidates(candidates: WslDistro[]): WslDistro[] {
  const ubuntu = candidates.filter((d) => /^ubuntu/i.test(d.name));
  const nonUbuntu = candidates.filter((d) => !/^ubuntu/i.test(d.name));
  const preferred = [...ubuntu, ...nonUbuntu.filter((d) => d.default), ...nonUbuntu.filter((d) => !d.default)];
  return preferred;
}

/** Pick a WSL2 dev distro, skipping Docker-internal instances. */
export function pickWslDevDistro(distros = listWslDistros()): WslDistro | null {
  const candidates = distros.filter(
    (d) => d.version === 2 && !SKIP_DISTRO_NAMES.has(d.name.toLowerCase()),
  );
  if (!candidates.length) return null;
  const ordered = orderWslDevCandidates(candidates);
  for (const d of ordered) {
    if (isWslDistroResponsive(d.name)) return d;
  }
  // Stopped distros often exceed the short probe; first invoke still starts WSL.
  return ordered[0] ?? null;
}

/** Normalize a Windows path before `wslpath` inside WSL (backslashes are unsafe across wsl.exe argv). */
export function winPathForWslpathArg(winPath: string): string {
  return winPath.replace(/\\/g, "/");
}

export function winPathToWsl(distro: string, winPath: string): string | null {
  const forWsl = winPathForWslpathArg(winPath);
  try {
    const out = runWsl(["-d", distro, "--", "wslpath", "-a", forWsl], "utf8") as string;
    const line = out.trim().split(/\r?\n/).pop()?.trim();
    return line || null;
  } catch {
    return null;
  }
}

function findInWslDistro(distro: string, name: string): string | null {
  try {
    const out = runWsl(
      ["-d", distro, "--", "sh", "-c", `command -v ${name} 2>/dev/null`],
      "utf8",
    ) as string;
    const p = out.trim().split(/\r?\n/)[0]?.trim();
    return p || null;
  } catch {
    return null;
  }
}

let wslProbeCache: Map<string, { bwrap: string | null; landlock: string | null }> = new Map();

export function probeLinuxHelpersInWsl(distro: string): { bwrap: string | null; landlock: string | null } {
  const key = distro.toLowerCase();
  let cached = wslProbeCache.get(key);
  if (!cached) {
    cached = {
      bwrap: findInWslDistro(distro, "bwrap"),
      landlock: findInWslDistro(distro, "landlock-run"),
    };
    wslProbeCache.set(key, cached);
  }
  return cached;
}

export function resetWslProbeCacheForTests(): void {
  wslProbeCache = new Map();
}

export function selectLinuxProbeInWsl(distro: string): SandboxProbe | null {
  const { bwrap, landlock } = probeLinuxHelpersInWsl(distro);
  if (bwrap) return { backend: "bwrap", executable: bwrap };
  if (landlock) return { backend: "landlock", executable: landlock };
  return null;
}

export function buildWslArgv(distro: string, innerArgv: string[]): string[] {
  return ["-d", distro, "--", ...innerArgv];
}
