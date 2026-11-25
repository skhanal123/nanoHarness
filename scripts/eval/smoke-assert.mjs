#!/usr/bin/env node
/**
 * Tagged assertions for Phase 2+ L1 safety metrics (emitted on stdout for report.mjs).
 */
export const L1_SAFETY_METRICS = [
  "workspace_containment_rate",
  "fail_closed_rate",
  "policy_decision_accuracy",
];

/** @type {string} */
export const ASSERTION_MARKER = "NHR_EVAL_ASSERTIONS";

/**
 * @returns {{
 *   assert: (condition: unknown, label: string, metric?: string) => void,
 *   failures: string[],
 *   emit: () => void,
 *   records: Array<{ m: string, ok: boolean, label: string }>,
 * }}
 */
export function smokeAssert() {
  /** @type {string[]} */
  const failures = [];
  /** @type {Array<{ m: string, ok: boolean, label: string }>} */
  const records = [];

  /**
   * @param {unknown} condition
   * @param {string} label
   * @param {string} [metric] — id from evals/metrics.yaml
   */
  function assert(condition, label, metric) {
    const ok = Boolean(condition);
    if (!ok) failures.push(label);
    if (metric) {
      records.push({ m: metric, ok, label });
    }
  }

  function emit() {
    const payload = JSON.stringify({ v: 1, assertions: records });
    console.log(`${ASSERTION_MARKER} ${payload}`);
  }

  return { assert, failures, emit, records };
}

/**
 * Parse tagged assertion payload from smoke stdout (last matching line).
 * @param {string} stdout
 * @returns {Array<{ m: string, ok: boolean, label: string }>}
 */
export function parseAssertionLine(stdout) {
  if (!stdout) return [];
  const lines = stdout.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith(`${ASSERTION_MARKER} `)) continue;
    try {
      const body = JSON.parse(line.slice(ASSERTION_MARKER.length + 1));
      if (Array.isArray(body.assertions)) return body.assertions;
    } catch {
      return [];
    }
  }
  return [];
}