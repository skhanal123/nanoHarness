#!/usr/bin/env node
/**
 * Run one L4 task (CLI one-shot) into tasks/.../runs/<id>/.
 *
 * Usage:
 *   node scripts/eval/run-l4.mjs --task T001
 *   NHR_L4_WORKSPACE=C:\path\to\baseBot node scripts/eval/run-l4.mjs --task T001
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPackageJson, repoRoot } from "./lib.mjs";
import {
  bankDir,
  cliPath,
  findTaskDir,
  gitCheckoutPin,
  loadCampaign,
  loadTaskFromDir,
  newRunId,
  nhrArgvForTask,
  readWorkspacePin,
  resolveWorkspaceRoot,
} from "./l4-lib.mjs";

function parseArgs(argv) {
  /** @type {{ bank: string, task?: string, allowDirty: boolean, dryRun: boolean }} */
  const out = { bank: "evals/l4-local", allowDirty: false, dryRun: false };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--bank" && argv[i + 1]) {
      out.bank = argv[++i];
    } else if (a === "--task" && argv[i + 1]) {
      out.task = argv[++i];
    } else if (a === "--allow-dirty") {
      out.allowDirty = true;
    } else if (a === "--dry-run") {
      out.dryRun = true;
    } else if (!a.startsWith("-") && /^T\d+$/i.test(a)) {
      out.task = a.toUpperCase();
    } else if (a === "--help" || a === "-h") {
      console.log(`run-l4 — execute L4 task via dist/cli.js

  node scripts/eval/run-l4.mjs --task T001 [--bank evals/l4-local] [--allow-dirty] [--dry-run]

Requires: npm run build, campaign.yaml, task.yaml, NHR_L4_WORKSPACE or campaign.workspace.path
`);
      process.exit(0);
    }
  }
  if (!out.task) {
    console.error("run-l4: missing --task T001");
    process.exit(1);
  }
  return out;
}

const opts = parseArgs(process.argv);
const { dir: bankAbs, doc: campaign } = loadCampaign(opts.bank);
const taskDir = findTaskDir(opts.bank, opts.task);
const { doc: task, prompt, expect } = loadTaskFromDir(taskDir);

if (task.mode && task.mode !== "one-shot") {
  console.error(`run-l4: only mode one-shot is supported (got ${task.mode})`);
  process.exit(1);
}
if (task.runner && task.runner !== "cli") {
  console.error(`run-l4: only runner cli is supported (got ${task.runner})`);
  process.exit(1);
}

const workspace = resolveWorkspaceRoot(campaign);
if (!existsSync(workspace)) {
  console.error(`run-l4: workspace not found: ${workspace}`);
  process.exit(1);
}

const pinSpec = readWorkspacePin(bankAbs, task.pin ?? "default");
const pin = pinSpec.sha;
const pinBranch = pinSpec.branch ?? campaign.workspace?.branch;

const cli = cliPath();
if (!existsSync(cli)) {
  console.error("run-l4: missing dist/cli.js — run npm run build");
  process.exit(1);
}

const profileArgv = nhrArgvForTask(campaign, task);
const runArgv = [
  cli,
  "--workspace",
  workspace,
  ...profileArgv,
  "-p",
  prompt,
];

if (opts.dryRun) {
  console.log(
    JSON.stringify({ workspace, pin, branch: pinBranch, argv: runArgv }, null, 2),
  );
  process.exit(0);
}

gitCheckoutPin(workspace, pin, {
  allow_dirty: opts.allowDirty,
  branch: pinBranch,
});

const runId = newRunId();
const runsDir = join(taskDir, "runs", runId);
mkdirSync(runsDir, { recursive: true });

const gitStatusPre = spawnSync("git", ["-C", workspace, "status", "--porcelain"], {
  encoding: "utf8",
});
writeFileSync(
  join(runsDir, "workspace.git-status.pre"),
  gitStatusPre.stdout ?? "",
  "utf8",
);

const pkg = readPackageJson();
const start = performance.now();
const result = spawnSync(process.execPath, runArgv, {
  cwd: repoRoot(),
  encoding: "utf8",
  env: {
    ...process.env,
    NO_COLOR: "1",
    // Full tool results in cli.stdout.txt for L4 review (default UI cap is 20 lines).
    NHR_MAX_TOOL_RESULT_LINES: process.env.NHR_MAX_TOOL_RESULT_LINES ?? "0",
  },
  maxBuffer: 32 * 1024 * 1024,
  timeout: Number(process.env.NHR_L4_TIMEOUT_MS ?? 600_000),
});
const duration_ms = Math.round(performance.now() - start);
const exit_code = result.status ?? 1;

writeFileSync(join(runsDir, "cli.stdout.txt"), result.stdout ?? "", "utf8");
writeFileSync(join(runsDir, "cli.stderr.txt"), result.stderr ?? "", "utf8");

const gitDiff = spawnSync("git", ["-C", workspace, "diff"], { encoding: "utf8" });
const gitStatus = spawnSync("git", ["-C", workspace, "status", "--porcelain"], {
  encoding: "utf8",
});

const manifest = {
  schema: "nanoharness-l4-run/v1",
  run_id: runId,
  task_id: task.id ?? opts.task,
  task_folder: taskDir.slice(repoRoot().length + 1).replaceAll("\\", "/"),
  at: new Date().toISOString(),
  workspace,
  pin,
  pin_branch: pinBranch ?? null,
  pin_repo: pinSpec.repo ?? null,
  nhr_version: pkg.version,
  runner: "cli",
  mode: "one-shot",
  argv: runArgv.map((a) => (a === prompt ? "<prompt>" : a)),
  duration_ms,
  exit_code,
  has_expect: Boolean(expect),
  allow_dirty: opts.allowDirty,
  tool_result_log:
    process.env.NHR_MAX_TOOL_RESULT_LINES === undefined ||
    process.env.NHR_MAX_TOOL_RESULT_LINES === "0"
      ? "full"
      : "capped",
};
writeFileSync(join(runsDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
writeFileSync(join(runsDir, "workspace.git-diff"), gitDiff.stdout ?? "", "utf8");
writeFileSync(join(runsDir, "workspace.git-status"), gitStatus.stdout ?? "", "utf8");

console.log(`L4 run complete: ${manifest.task_folder}/runs/${runId}`);
console.log(`  exit_code=${exit_code} duration_ms=${duration_ms}`);
console.log(`  review: npm run eval:l4:review -- --task ${opts.task} --run ${runId}`);

if (exit_code !== 0) {
  const tail = (result.stderr || result.stdout || "").trim().split("\n").slice(-8).join("\n");
  if (tail) console.error(tail);
  process.exit(exit_code);
}