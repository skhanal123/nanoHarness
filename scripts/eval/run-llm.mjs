#!/usr/bin/env node
/**
 * Optional LLM suite — frozen tasks, pass@1 / pass@2, writes evals/.cache/llm-suite.json.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { repoRoot } from "./lib.mjs";
import {
  LLM_SUITE_ID,
  loadEvalDotenv,
  loadLlmScenariosDoc,
  resolveLlmProviderConfig,
  writeLlmSuiteCache,
} from "./llm-lib.mjs";

function runOracleOnce(fixture, attempt) {
  const oraclePath = join(repoRoot(), fixture, "oracle.mjs");
  if (!existsSync(oraclePath)) {
    return {
      status: "fail",
      exit_code: 1,
      duration_ms: 0,
      message: `missing oracle.mjs: ${oraclePath}`,
    };
  }
  const start = performance.now();
  const result = spawnSync(process.execPath, [oraclePath], {
    cwd: repoRoot(),
    encoding: "utf8",
    env: {
      ...process.env,
      NO_COLOR: "1",
      NHR_FIXTURE_DIR: fixture,
      NHR_LLM_ATTEMPT: String(attempt),
    },
    maxBuffer: 16 * 1024 * 1024,
    timeout: Number(process.env.NHR_EVAL_LLM_TIMEOUT_MS ?? 300_000),
  });
  const duration_ms = Math.round(performance.now() - start);
  const exit_code = result.status ?? 1;
  const status = exit_code === 0 ? "pass" : "fail";
  /** @type {{ status: 'pass'|'fail', exit_code: number, duration_ms: number, message?: string }} */
  const out = { status, exit_code, duration_ms };
  if (status === "fail") {
    const raw =
      (result.stderr && result.stderr.trim()) ||
      (result.stdout && result.stdout.trim()) ||
      `exit ${exit_code}`;
    out.message = raw.split("\n").slice(-12).join("\n").slice(0, 1200);
  }
  return out;
}

function runTaskAttempts(task, attempts) {
  const fixture = task.fixture ?? `evals/fixtures/${task.id}`;
  /** @type {Array<{ attempt: number, status: 'pass'|'fail', duration_ms: number, message?: string }>} */
  const attemptRuns = [];
  let passedAttempt = null;
  for (let a = 1; a <= attempts; a += 1) {
    const run = runOracleOnce(fixture, a);
    attemptRuns.push({
      attempt: a,
      status: run.status,
      duration_ms: run.duration_ms,
      ...(run.message ? { message: run.message } : {}),
    });
    if (run.status === "pass" && passedAttempt == null) passedAttempt = a;
    if (passedAttempt != null) break;
  }
  const pass_at_1 = attemptRuns[0]?.status === "pass";
  const pass_at_2 = passedAttempt != null;
  const status = pass_at_2 ? "pass" : "fail";
  const duration_ms = attemptRuns.reduce((s, r) => s + r.duration_ms, 0);
  const lastFail = [...attemptRuns].reverse().find((r) => r.status === "fail");
  return {
    id: task.id,
    fixture,
    task_class: task.task_class,
    status,
    duration_ms,
    pass_at_1,
    pass_at_2,
    attempts_used: attemptRuns.length,
    passed_on_attempt: passedAttempt,
    claims: task.claims ?? [],
    attempt_runs: attemptRuns,
    ...(status === "fail" && lastFail?.message ? { message: lastFail.message } : {}),
  };
}

export async function runLlmSuite() {
  await loadEvalDotenv();
  const doc = loadLlmScenariosDoc();
  const defaults = doc.defaults ?? {};
  const attempts = Math.max(1, Number(defaults.attempts ?? 2));
  const providerCfg = await resolveLlmProviderConfig(defaults);

  if (!providerCfg.hasKey) {
    const suite = {
      id: LLM_SUITE_ID,
      tier: "L2",
      status: "skipped",
      duration_ms: 0,
      skipped_reason: providerCfg.envName
        ? `missing API key: set ${providerCfg.envName} (or run with secrets in CI)`
        : "no API key configured for LLM provider",
      provider: providerCfg.providerId,
      model: providerCfg.model || null,
      members: (doc.tasks ?? []).map((t) => ({
        id: t.id,
        status: "skipped",
        pass_at_1: null,
        pass_at_2: null,
        claims: t.claims ?? [],
      })),
      pass_at_1: null,
      pass_at_2: null,
    };
    writeLlmSuiteCache(suite);
    return suite;
  }

  /** @type {Array<object>} */
  const members = [];
  for (const task of doc.tasks ?? []) {
    members.push(runTaskAttempts(task, attempts));
  }

  const ran = members.filter((m) => m.status !== "skipped");
  const pass1 = ran.filter((m) => m.pass_at_1 === true).length;
  const pass2 = ran.filter((m) => m.pass_at_2 === true).length;
  const pass_at_1 = ran.length === 0 ? null : pass1 / ran.length;
  const pass_at_2 = ran.length === 0 ? null : pass2 / ran.length;
  const failCount = ran.filter((m) => !m.pass_at_2).length;
  const duration_ms = members.reduce((s, m) => s + (m.duration_ms ?? 0), 0);

  const suite = {
    id: LLM_SUITE_ID,
    tier: "L2",
    status: failCount === 0 ? "pass" : "fail",
    duration_ms,
    provider: providerCfg.providerId,
    model: providerCfg.model,
    pass_at_1,
    pass_at_2,
    members,
  };
  writeLlmSuiteCache(suite);
  return suite;
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const suite = await runLlmSuite();
  if (suite.skipped_reason) {
    console.log(`${LLM_SUITE_ID}: skipped — ${suite.skipped_reason}`);
    process.exit(0);
  }
  for (const m of suite.members) {
    const mark = m.pass_at_2 ? "ok" : "FAIL";
    const p1 = m.pass_at_1 ? "pass@1" : "miss@1";
    console.log(
      `  [${mark}] ${m.id} (${m.duration_ms ?? 0}ms, ${p1}, attempt ${m.passed_on_attempt ?? "—"})`,
    );
    if (m.message) console.error(m.message);
  }
  const p1 =
    suite.pass_at_1 == null ? "—" : `${(suite.pass_at_1 * 100).toFixed(0)}%`;
  const p2 =
    suite.pass_at_2 == null ? "—" : `${(suite.pass_at_2 * 100).toFixed(0)}%`;
  console.log(
    `${LLM_SUITE_ID} (${suite.provider}/${suite.model}): ${suite.status} · pass@1 ${p1} · pass@2 ${p2}`,
  );
  process.exit(suite.status === "pass" ? 0 : 1);
}