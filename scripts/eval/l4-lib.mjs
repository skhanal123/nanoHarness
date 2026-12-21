#!/usr/bin/env node
/**
 * L4 local campaign helpers (gitignored bank under evals/l4-local/).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadYaml, repoRoot } from "./lib.mjs";

/** @param {string} bankRel — repo-relative, default evals/l4-local */
export function bankDir(bankRel = "evals/l4-local") {
  return join(repoRoot(), bankRel);
}

export function loadCampaign(bankRel = "evals/l4-local") {
  const dir = bankDir(bankRel);
  const path = join(dir, "campaign.yaml");
  if (!existsSync(path)) {
    throw new Error(`missing ${path} — add campaign.yaml or pass --bank`);
  }
  return { dir, doc: loadYaml(join(bankRel, "campaign.yaml")) };
}

/**
 * @param {string} taskDirAbs
 */
export function loadTaskFromDir(taskDirAbs) {
  const taskYaml = join(taskDirAbs, "task.yaml");
  if (!existsSync(taskYaml)) {
    throw new Error(`missing task.yaml: ${taskYaml}`);
  }
  const rel = taskDirAbs.slice(repoRoot().length + 1).replaceAll("\\", "/");
  const doc = loadYaml(rel + "/task.yaml");
  const taskMdPath = join(taskDirAbs, "task.md");
  const taskMd = existsSync(taskMdPath) ? readFileSync(taskMdPath, "utf8") : "";
  const prompt = doc.user_message?.trim() || extractPromptFromTaskMd(taskMd);
  if (!prompt) {
    throw new Error(`no prompt in task.yaml user_message or task.md: ${taskDirAbs}`);
  }
  let expect;
  const expectPath = join(taskDirAbs, "expect.yaml");
  if (existsSync(expectPath)) {
    const expectRel = expectPath.slice(repoRoot().length + 1).replaceAll("\\", "/");
    expect = loadYaml(expectRel);
  }
  return { doc, prompt, expect, taskDirAbs };
}

/** @param {string} md */
export function extractPromptFromTaskMd(md) {
  const block = md.match(/\*\*User prompt\*\*[\s\S]*?```(?:text)?\s*([\s\S]*?)```/i);
  return block?.[1]?.trim() ?? "";
}

/** @param {string} md */
export function extractObservableFromTaskMd(md) {
  const after = md.split(/\*\*Success observable\*\*/i)[1];
  if (!after) return "";
  const beforeNext = after.split(/\*\*/)[0];
  return beforeNext.replace(/^[\s\n]+/, "").trim();
}

/**
 * @param {string} runsDir
 * @param {string} [runId]
 */
export function resolveRunDir(runsDir, runId) {
  if (!existsSync(runsDir)) {
    throw new Error(`no runs/ yet: ${runsDir}`);
  }
  if (runId) {
    const p = join(runsDir, runId);
    if (!existsSync(p)) throw new Error(`missing run dir: ${p}`);
    return p;
  }
  const dirs = readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  if (!dirs.length) throw new Error(`no runs in ${runsDir}`);
  return join(runsDir, dirs.at(-1));
}

/**
 * @param {object} campaign
 */
export function resolveWorkspaceRoot(campaign) {
  const envName = campaign.workspace?.path_env ?? "NHR_L4_WORKSPACE";
  const fromEnv = process.env[envName]?.trim();
  if (fromEnv) return resolve(fromEnv);
  const fallback = campaign.workspace?.path;
  if (fallback) return resolve(fallback);
  throw new Error(
    `set ${envName} (or campaign.workspace.path) to the disposable eval repo, e.g. baseBot`,
  );
}

/** @param {string} text */
export function parseWorkspacePinFile(text) {
  /** @type {{ repo?: string, branch?: string, sha?: string }} */
  const out = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const kv = line.match(/^([a-z_]+):\s*(.+)$/i);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === "repo") out.repo = val;
      else if (key === "branch") out.branch = val;
      else if (key === "sha" || key === "commit" || key === "pin") {
        out.sha = val.toLowerCase();
      }
      continue;
    }
    if (/^[0-9a-f]{40}$/i.test(line)) out.sha = line.toLowerCase();
  }
  return out;
}

/**
 * @param {string} bankDirAbs
 * @param {string} [taskPin]
 * @returns {{ sha: string, repo?: string, branch?: string }}
 */
export function readWorkspacePin(bankDirAbs, taskPin) {
  if (taskPin && taskPin !== "default" && /^[0-9a-f]{40}$/i.test(taskPin)) {
    return { sha: taskPin.toLowerCase() };
  }
  const pinFile =
    taskPin && taskPin !== "default"
      ? join(bankDirAbs, taskPin)
      : join(bankDirAbs, "workspace-pin.txt");
  if (!existsSync(pinFile)) {
    throw new Error(`missing pin file: ${pinFile}`);
  }
  const parsed = parseWorkspacePinFile(readFileSync(pinFile, "utf8"));
  const sha = parsed.sha;
  if (!sha || !/^[0-9a-f]{40}$/i.test(sha)) {
    throw new Error(`invalid pin in ${pinFile}: need sha/commit (40 hex chars)`);
  }
  return { ...parsed, sha };
}

/**
 * @param {string} workspace — unused; kept for call-site stability
 * @param {string} bankDirAbs
 * @param {string} [taskPin]
 */
export function readPinSha(workspace, bankDirAbs, taskPin) {
  return readWorkspacePin(bankDirAbs, taskPin).sha;
}

/**
 * @param {string} workspace
 * @param {string} sha
 * @param {{ allow_dirty?: boolean, branch?: string }} [opts]
 */
export function gitCheckoutPin(workspace, sha, opts = {}) {
  const status = spawnSync("git", ["-C", workspace, "status", "--porcelain"], {
    encoding: "utf8",
  });
  if (status.status !== 0) {
    throw new Error(`git status failed in ${workspace}`);
  }
  const dirty = (status.stdout ?? "").trim();
  if (dirty && !opts.allow_dirty) {
    throw new Error(
      `workspace dirty at ${workspace}; commit/stash or re-run with --allow-dirty`,
    );
  }
  if (opts.branch) {
    const coBr = spawnSync("git", ["-C", workspace, "checkout", opts.branch], {
      encoding: "utf8",
    });
    if (coBr.status !== 0) {
      throw new Error(
        `git checkout ${opts.branch} failed: ${(coBr.stderr || coBr.stdout || "").trim()}`,
      );
    }
    const reset = spawnSync("git", ["-C", workspace, "reset", "--hard", sha], {
      encoding: "utf8",
    });
    if (reset.status !== 0) {
      throw new Error(
        `git reset --hard ${sha} failed: ${(reset.stderr || reset.stdout || "").trim()}`,
      );
    }
    return;
  }
  const co = spawnSync("git", ["-C", workspace, "checkout", sha], {
    encoding: "utf8",
  });
  if (co.status !== 0) {
    throw new Error(
      `git checkout ${sha} failed: ${(co.stderr || co.stdout || "").trim()}`,
    );
  }
}

/**
 * @param {object} campaign
 * @param {object} task
 */
export function nhrArgvForTask(campaign, task) {
  const preset = task.profile_preset ?? "one_shot_readonly";
  const presets = campaign.profiles ?? {};
  const flags = presets[preset];
  if (!flags?.length) {
    throw new Error(`unknown profile_preset "${preset}" — set campaign.profiles.${preset}`);
  }
  /** @type {string[]} */
  const argv = ["--no-color", ...flags];

  const extra = task.cli_args ?? task.args;
  if (extra != null) {
    if (!Array.isArray(extra) || extra.some((x) => typeof x !== "string")) {
      throw new Error("task.cli_args must be a string array (e.g. [--trust, --sandbox, none])");
    }
    argv.push(...extra);
  }

  if (task.trust === true) {
    argv.push("--trust");
  }

  const model = { ...(campaign.model ?? {}), ...(task.model ?? {}) };
  if (model.provider) argv.push("--provider", String(model.provider));
  if (model.model) argv.push("--model", String(model.model));
  return argv;
}

export function cliPath() {
  return join(repoRoot(), "dist/cli.js");
}

export function newRunId() {
  const t = new Date().toISOString().replaceAll(":", "-").replace(/\..+/, "Z");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${t}_${suffix}`;
}

/**
 * @param {string} bankRel
 * @param {string} taskId — e.g. T001
 */
export function findTaskDir(bankRel, taskId) {
  const tasksRoot = join(bankDir(bankRel), "tasks");
  if (!existsSync(tasksRoot)) {
    throw new Error(`missing tasks dir: ${tasksRoot}`);
  }
  const names = readdirSync(tasksRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => d.name);
  const idUpper = taskId.toUpperCase();
  const hit =
    names.find((n) => n.toUpperCase().startsWith(`${idUpper}-`)) ??
    names.find((n) => n.toUpperCase() === idUpper);
  if (!hit) {
    throw new Error(`no task folder for ${taskId} under ${tasksRoot}`);
  }
  return join(tasksRoot, hit);
}