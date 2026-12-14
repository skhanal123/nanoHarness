import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { noteSandboxActive, planBashSpawn, type BashSpawnPlan } from "../sandbox/index.ts";
import { envForBashChild } from "./bash-env.ts";
import { finalizeBashCommand, normalizeSpawnExitCode } from "./bash-exit.ts";
import type { ToolDefinition } from "../types.ts";
import { truncateTail } from "./truncate.ts";
import { getWorkspaceRoot } from "./util.ts";

// kept for backwards compatibility with the old location
export { truncateTail };

// Which bash to run. On Windows prefer Git Bash by its full path, like pi does:
// plain "bash" can be the WSL launcher in System32, which sees a different file system.
export function findBash(): string {
  if (process.platform !== "win32") return "bash";
  const candidates = [
    `${process.env.ProgramFiles}\\Git\\bin\\bash.exe`,
    `${process.env["ProgramFiles(x86)"]}\\Git\\bin\\bash.exe`,
    `${process.env.LOCALAPPDATA}\\Programs\\Git\\bin\\bash.exe`,
  ];
  const known = candidates.find((p) => existsSync(p));
  if (known) return known;
  // Git can live on any drive, so also look along PATH, skipping the WSL launcher in System32
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir || /\\system32$/i.test(dir.replace(/\\+$/, ""))) continue;
    const candidate = join(dir, "bash.exe");
    if (existsSync(candidate)) return candidate;
  }
  return "bash"; // fall back to whatever bash is on PATH
}

export function planBashForUserCommand(workspace: string, userCommand: string): {
  plan: BashSpawnPlan;
  bash: string;
  spawnCommand: string;
} {
  const bash = findBash();
  const spawnCommand = finalizeBashCommand(userCommand);
  const plan = planBashSpawn(workspace, bash, spawnCommand);
  return { plan, bash, spawnCommand };
}

/** Same spawn path as the bash tool; for regression oracles (`--sandbox none`). */
export function spawnBashChoreSync(
  workspace: string,
  userCommand: string,
): { output: string; exitCode: number } {
  const { plan } = planBashForUserCommand(workspace, userCommand);
  const result = spawnSync(plan.file, plan.args, {
    cwd: workspace,
    env: envForBashChild(),
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return { output, exitCode: normalizeSpawnExitCode(result.status) };
}

function runBash(command: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    const workspace = getWorkspaceRoot();
    const { plan } = planBashForUserCommand(workspace, command);
    noteSandboxActive(plan);
    const child = spawn(plan.file, plan.args, {
      cwd: workspace,
      env: envForBashChild(),
      windowsHide: true,
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => {
      // child.kill() does not kill grandchildren on Windows; taskkill /T kills the whole tree
      if (process.platform === "win32") spawn("taskkill", ["/F", "/T", "/PID", String(child.pid)]);
      else child.kill("SIGKILL");
      out += `\n[timed out after ${timeoutMs / 1000}s]`;
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve(`failed to start bash: ${e.message}`);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(`${out}\n[exit code: ${normalizeSpawnExitCode(code)}]`);
    });
  });
}

export const bashTool: ToolDefinition = {
  name: "bash",
  description: "Run a bash command in the current folder. Returns stdout, stderr and the exit code.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "The bash command to run" },
      timeout: { type: "number", description: "Timeout in seconds (default 30)" },
    },
    required: ["command"],
  },
  async execute(args) {
    const seconds = typeof args.timeout === "number" ? args.timeout : 30;
    return truncateTail(await runBash(String(args.command), seconds * 1000));
  },
};