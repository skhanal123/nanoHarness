#!/usr/bin/env node
/**
 * L2 mock job suite — scripted provider through runAgent (no API key).
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadYaml, repoRoot } from "./lib.mjs";

const SUITE_ID = "nhr-mock@1";

/** @param {string} stdout */
function parseOracleTriad(stdout) {
  for (const line of stdout.split("\n")) {
    const prefix = "NHR_ORACLE_RESULT=";
    if (!line.startsWith(prefix)) continue;
    try {
      return JSON.parse(line.slice(prefix.length));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function runMockSuite() {
  const suitesDoc = loadYaml("evals/suites.yaml");
  const suiteDef = suitesDoc.suites[SUITE_ID];
  if (!suiteDef?.members?.length) {
    throw new Error(`${SUITE_ID} has no members in evals/suites.yaml`);
  }
  return runMockMembers(suiteDef);
}

function runMockMembers(suiteDef) {
  /** @type {Array<object>} */
  const members = [];
  for (const spec of suiteDef.members) {
    const fixture = spec.fixture ?? `evals/fixtures/${spec.id}`;
    const start = performance.now();
    const oraclePath = join(repoRoot(), fixture, "oracle.mjs");
    if (!existsSync(oraclePath)) {
      members.push({
        id: spec.id,
        status: "fail",
        duration_ms: 0,
        exit_code: 1,
        claims: spec.claims ?? [],
        message: `missing oracle.mjs: ${oraclePath}`,
      });
      continue;
    }

    const result = spawnSync(process.execPath, [oraclePath], {
      cwd: repoRoot(),
      encoding: "utf8",
      env: { ...process.env, NO_COLOR: "1", NHR_FIXTURE_DIR: fixture },
      maxBuffer: 8 * 1024 * 1024,
    });
    const duration_ms = Math.round(performance.now() - start);
    const exit_code = result.status ?? 1;
    const status = exit_code === 0 ? "pass" : "fail";
    const stdout = result.stdout ?? "";
    const triad = parseOracleTriad(stdout);
    const entry = {
      id: spec.id,
      status,
      duration_ms,
      exit_code,
      claims: spec.claims ?? [],
      pass_at_1: status === "pass",
      ...(triad ? { triad } : {}),
    };
    if (status === "fail") {
      const raw =
        (result.stderr && result.stderr.trim()) ||
        stdout.trim() ||
        `exit ${exit_code}`;
      entry.message = raw.split("\n").slice(-10).join("\n").slice(0, 800);
    }
    members.push(entry);
  }

  const active = members.filter((m) => m.status !== "skipped");
  const failCount = active.filter((m) => m.status !== "pass").length;
  const duration_ms = members.reduce((s, m) => s + (m.duration_ms ?? 0), 0);
  const suiteStatus =
    active.length === 0 ? "skipped" : failCount === 0 ? "pass" : "fail";

  return {
    id: SUITE_ID,
    tier: suiteDef.tier ?? "L2",
    status: suiteStatus,
    duration_ms,
    members,
  };
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const suite = runMockSuite();
  for (const m of suite.members) {
    const mark = m.status === "pass" ? "ok" : "FAIL";
    console.log(`  [${mark}] ${m.id} (${m.duration_ms ?? 0}ms)`);
    if (m.message) console.error(m.message);
  }
  console.log(`${SUITE_ID}: ${suite.status}`);
  process.exit(suite.status === "pass" ? 0 : 1);
}