import { dirname, join } from "node:path";
import { winPathToWsl } from "./wsl.ts";

const NHR_BIN = "/tmp/nhr-bin";

/** Windows directory hosting the Node binary running nhr. */
export function hostNodeWinDir(): string {
  return dirname(process.execPath);
}

/** Windows PATH dirs exported into WSL sandbox chores (Node + common npm shims). */
export function hostPathDirsForWslChore(): string[] {
  const seen = new Set<string>();
  const add = (p: string) => {
    const norm = p.replace(/[/\\]+$/, "");
    if (norm) seen.add(norm);
  };
  add(hostNodeWinDir());
  const appData = process.env.APPDATA;
  if (appData) add(join(appData, "npm"));
  return [...seen];
}

export function mapHostDirsToWsl(distro: string, winDirs: string[]): string[] {
  const out: string[] = [];
  for (const d of winDirs) {
    const mapped = winPathToWsl(distro, d);
    if (mapped) out.push(mapped);
  }
  return out;
}

/**
 * Bash prelude: a Linux `node` shim that execs host `node.exe` plus PATH entries for npm globals.
 * Sandboxed WSL bash otherwise sees no Windows Node (`pnpm: exec: node: not found`).
 */
export function buildWslHostToolchainPreamble(wslPathDirs: string[]): string {
  if (!wslPathDirs.length) return "";
  const nodeDir = wslPathDirs[0]!;
  const nodeDirSql = nodeDir.replace(/'/g, `'\"'\"'`);
  const pathPrefix = [...new Set([NHR_BIN, ...wslPathDirs])].join(":");
  const shimLines = [
    "#!/bin/sh",
    'if [ "$1" = "-e" ] || [ "$1" = "--eval" ]; then exec "$NODE_DIR/node.exe" "$@"; fi',
    'if [ -n "$1" ] && [ -e "$1" ]; then w=$(wslpath -w "$1" 2>/dev/null || echo "$1"); shift; exec "$NODE_DIR/node.exe" "$w" "$@"; fi',
    'exec "$NODE_DIR/node.exe" "$@"',
  ];
  const q = (s: string) => s.replace(/'/g, `'\"'\"'`);
  const writeLines = shimLines.map(
    (line, i) => `printf '%s\\n' '${q(line)}' ${i === 0 ? ">" : ">>"} ${NHR_BIN}/node`,
  );
  return [
    `NODE_DIR='${nodeDirSql}'`,
    `mkdir -p ${NHR_BIN}`,
    ...writeLines,
    `chmod +x ${NHR_BIN}/node`,
    `export PATH="${pathPrefix}:$PATH"`,
  ].join("; ");
}

/** Prefix `command` for WSL+bwrap spawn; null when host Node cannot be mapped into the distro. */
export function wrapCommandForWslSandbox(distro: string, command: string): string | null {
  if (process.platform !== "win32") return command;
  const wslDirs = mapHostDirsToWsl(distro, hostPathDirsForWslChore());
  if (!wslDirs.length) return null;
  const preamble = buildWslHostToolchainPreamble(wslDirs);
  return `${preamble}; ${command}`;
}