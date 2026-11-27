#!/usr/bin/env node
/**
 * Shared helpers for npm run eval — run smokes, load eval YAML, paths, timing.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { parseAssertionLine } from "./smoke-assert.mjs";

const __dir = dirname(fileURLToPath(import.meta.url));

/** Eval harness (report generator) version — bump when report semantics change. */
export const HARNESS_VERSION = "1.4.0";

export const RELEASE_GATE = "release_gate_v1 phase_5";

export function repoRoot() {
  return join(__dir, "../..");
}

export function loadText(relPath) {
  return readFileSync(join(repoRoot(), relPath), "utf8");
}

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** Parse tracked eval YAML (requires devDependency `yaml`). */
export function loadYaml(relPath) {
  let parse;
  try {
    ({ parse } = require("yaml"));
  } catch {
    throw new Error(
      `Cannot parse ${relPath}: install devDependency "yaml" (npm install -D yaml)`,
    );
  }
  return parse(loadText(relPath));
}

/**
 * @param {string} scriptPath — repo-relative path to a smoke .mjs
 * @param {{ id?: string }} [opts]
 * @returns {{ id: string, script: string, status: 'pass'|'fail', duration_ms: number, exit_code: number, message?: string }}
 */
export function runScript(scriptPath, opts = {}) {
  const root = repoRoot();
  const abs = join(root, scriptPath);
  const id = opts.id ?? scriptPath;
  const start = performance.now();
  const result = spawnSync(process.execPath, [abs], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    maxBuffer: 10 * 1024 * 1024,
  });
  const duration_ms = Math.round(performance.now() - start);
  const exit_code = result.status ?? 1;
  const status = exit_code === 0 ? "pass" : "fail";
  /** @type {{ id: string, script: string, status: 'pass'|'fail', duration_ms: number, exit_code: number, message?: string }} */
  const out = {
    id,
    script: scriptPath,
    status,
    duration_ms,
    exit_code,
  };
  const stdout = result.stdout ?? "";
  const assertions = parseAssertionLine(stdout);
  if (assertions.length) {
    out.assertions = assertions;
  }

  if (status === "fail") {
    const raw =
      (result.stderr && result.stderr.trim()) ||
      stdout.trim() ||
      `exit ${exit_code}`;
    out.message = raw.split("\n").slice(-8).join("\n").slice(0, 800);
  }
  return out;
}

export function newRunId() {
  return randomUUID();
}

export function readPackageJson() {
  return JSON.parse(loadText("package.json"));
}

export function gitInfo() {
  const r = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot(),
    encoding: "utf8",
  });
  if (r.status !== 0) return undefined;
  const commit = r.stdout.trim();
  const dirty =
    spawnSync("git", ["status", "--porcelain"], {
      cwd: repoRoot(),
      encoding: "utf8",
    }).stdout.trim().length > 0;
  return { commit, dirty };
}

/** @returns {'full' | 'l1-only'} */
export function evalProfile() {
  if (process.argv.includes("--l1-only")) return "l1-only";
  const tier = (process.env.NHR_EVAL_MAX_TIER ?? "").trim().toUpperCase();
  return tier === "L1" ? "l1-only" : "full";
}

export function environmentManifest() {
  const profile = evalProfile();
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    ci: Boolean(process.env.CI),
    eval_profile: profile,
  };
}

export function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.ceil((p / 100) * sortedAsc.length) - 1,
  );
  return sortedAsc[Math.max(0, idx)];
}

export function writeRepoFile(relPath, contents) {
  const abs = join(repoRoot(), relPath);
  const dir = dirname(abs);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(abs, contents, "utf8");
  return abs;
}

export function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}