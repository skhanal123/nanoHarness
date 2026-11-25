#!/usr/bin/env node
/**
 * Phase 1 eval aggregator — L1 contract suite, report JSON, JUnit, summary, terminal card.
 */
import {
  HARNESS_VERSION,
  RELEASE_GATE,
  environmentManifest,
  escapeXml,
  gitInfo,
  loadYaml,
  newRunId,
  percentile,
  readPackageJson,
  repoRoot,
  writeRepoFile,
} from "./lib.mjs";
import { runContractSuite } from "./run-contract.mjs";

const PHASE = 2;

function plannedAssuranceSuite() {
  const suitesDoc = loadYaml("evals/suites.yaml");
  const suiteDef = suitesDoc.suites["nhr-assurance@1"];
  const members = (suiteDef?.members ?? []).map((m) => ({
    id: m.id,
    status: "planned",
    ...(m.claims ? { claims: m.claims } : {}),
  }));
  return {
    id: "nhr-assurance@1",
    tier: suiteDef?.tier ?? "L2",
    status: suiteDef?.status === "planned" ? "planned" : "planned",
    members,
  };
}

function buildClaimStatuses(contractSuite, claimsDoc) {
  /** @type {Map<string, 'pass'|'fail'>} */
  const byClaim = new Map();
  for (const m of contractSuite.members) {
    for (const cid of m.claims ?? []) {
      const prev = byClaim.get(cid);
      const next = m.status === "pass" ? "pass" : "fail";
      if (!prev || next === "fail") byClaim.set(cid, next);
    }
  }

  return Object.entries(claimsDoc.claims)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, def]) => {
      /** @type {'pass'|'fail'|'planned'|'deferred'|'not_run'} */
      let status;
      if (def.tier === "L1") {
        status = byClaim.get(id) ?? "not_run";
      } else if (def.status === "deferred") {
        status = "deferred";
      } else if (def.status === "planned" || def.verifier?.type === "oracle") {
        status = "planned";
      } else {
        status = "not_run";
      }
      const entry = {
        id,
        tier: def.tier,
        status,
      };
      if (def.verifier) {
        entry.verifier = {
          type: def.verifier.type,
          path: def.verifier.path,
        };
      }
      return entry;
    });
}

function aggregateAssertionMetrics(members) {
  /** @type {Record<string, { pass: number, total: number }>} */
  const buckets = {};
  for (const m of members) {
    for (const a of m.assertions ?? []) {
      const id = a.m;
      if (!id) continue;
      if (!buckets[id]) buckets[id] = { pass: 0, total: 0 };
      buckets[id].total += 1;
      if (a.ok) buckets[id].pass += 1;
    }
  }
  /** @type {Record<string, number|null>} */
  const rates = {};
  for (const [id, { pass, total }] of Object.entries(buckets)) {
    rates[id] = total === 0 ? null : pass / total;
  }
  return rates;
}

function buildMetrics(contractSuite, metricsDoc) {
  const total = contractSuite.members.length;
  const passed = contractSuite.members.filter((m) => m.status === "pass").length;
  const rate = total === 0 ? 0 : passed / total;

  const durations = contractSuite.members
    .map((m) => m.duration_ms)
    .sort((a, b) => a - b);
  const p95 = percentile(durations, 95);

  const phaseMetrics = metricsDoc.release_gate_v1?.[`phase_${PHASE}`] ?? [
    "regression_test_pass_rate",
  ];

  const assertionRates = aggregateAssertionMetrics(contractSuite.members);

  /** @type {Record<string, object>} */
  const metrics = {};

  const regDef = metricsDoc.metrics?.regression_test_pass_rate ?? {};
  metrics.regression_test_pass_rate = {
    value: rate,
    target: regDef.target ?? 1,
    unit: regDef.unit ?? "ratio",
    blocking: true,
    tier: "L1",
    passed: rate >= 1,
  };

  const durDef = metricsDoc.metrics?.duration_p95_ms ?? {};
  metrics.duration_p95_ms = {
    value: p95,
    unit: durDef.unit ?? "milliseconds",
    blocking: false,
    tier: durDef.tier ?? "L1",
  };

  for (const mid of phaseMetrics) {
    if (mid === "regression_test_pass_rate") continue;
    const def = metricsDoc.metrics?.[mid];
    if (!def) continue;
    if ((def.active_since_phase ?? 99) > PHASE) continue;
    if (assertionRates[mid] !== undefined) {
      const target = def.target ?? 1;
      const value = assertionRates[mid];
      const hasValue = value !== null;
      metrics[mid] = {
        value: hasValue ? value : null,
        target,
        unit: def.unit,
        blocking: Boolean(def.blocking),
        tier: def.tier,
        passed: hasValue ? value >= target : false,
      };
    } else {
      metrics[mid] = {
        value: null,
        target: def.target ?? null,
        unit: def.unit,
        blocking: Boolean(def.blocking),
        tier: def.tier,
        passed: false,
      };
    }
  }

  return { metrics, rate, p95, phaseMetrics };
}

function buildVerdict(metrics, phaseMetrics) {
  const blockingFailures = [];
  for (const mid of phaseMetrics) {
    const m = metrics[mid];
    if (!m?.blocking) continue;
    if (m.passed === false || m.value < (m.target ?? 1)) {
      blockingFailures.push(mid);
    }
  }
  const status = blockingFailures.length === 0 ? "pass" : "fail";
  const summary =
    status === "pass"
      ? `L1 contract suite passed; release gate phase_${PHASE} satisfied.`
      : `Blocking metrics failed: ${blockingFailures.join(", ")}.`;
  return { status, release_gate: RELEASE_GATE, blocking_failures: blockingFailures, summary };
}

function buildJUnit(contractSuite) {
  const total = contractSuite.members.length;
  const failures = contractSuite.members.filter((m) => m.status !== "pass").length;
  const timeSec = (contractSuite.duration_ms / 1000).toFixed(3);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="nanoharness-eval" tests="${total}" failures="${failures}" time="${timeSec}">`,
    `  <testsuite name="${escapeXml(contractSuite.id)}" tests="${total}" failures="${failures}" time="${timeSec}">`,
  ];
  for (const m of contractSuite.members) {
    const t = (m.duration_ms / 1000).toFixed(3);
    if (m.status === "pass") {
      lines.push(
        `    <testcase classname="${escapeXml(contractSuite.id)}" name="${escapeXml(m.id)}" time="${t}"/>`,
      );
    } else {
      lines.push(
        `    <testcase classname="${escapeXml(contractSuite.id)}" name="${escapeXml(m.id)}" time="${t}">`,
        `      <failure message="exit ${m.exit_code}">${escapeXml(m.message ?? "failed")}</failure>`,
        `    </testcase>`,
      );
    }
  }
  lines.push("  </testsuite>", "</testsuites>", "");
  return lines.join("\n");
}

function formatRatioPct(metric) {
  if (metric.value == null) return "—";
  return `${(Number(metric.value) * 100).toFixed(1)}%`;
}

function formatTargetPct(metric) {
  if (metric.target == null) return "—";
  if (metric.unit === "milliseconds") return String(metric.target);
  return `${(Number(metric.target) * 100).toFixed(0)}%`;
}

function buildSummaryMd(report) {
  const v = report.verdict.status.toUpperCase();
  const lines = [
    "## nanoHarness evaluation",
    "",
    `**Verdict:** ${v} · **Gate:** ${report.verdict.release_gate}`,
    "",
    "### Blocking",
    "",
    `| Metric | Value | Target | OK |`,
    `|--------|-------|--------|-----|`,
  ];
  for (const mid of report.card.blocking_section) {
    const m = report.metrics[mid];
    if (!m) continue;
    lines.push(
      `| ${mid} | ${formatRatioPct(m)} | ${formatTargetPct(m)} | ${m.passed ? "yes" : "no"} |`,
    );
  }
  lines.push(
    "",
    "### Suite " + report.suites[0].id,
    "",
    `| Member | Status | ms |`,
    `|--------|--------|-----|`,
  );
  for (const m of report.suites[0].members) {
    lines.push(`| ${m.id} | ${m.status} | ${m.duration_ms} |`);
  }
  lines.push(
    "",
    "Report: evals/results/" + report.manifest.product_version + ".json",
    "",
  );
  return lines.join("\n");
}

function printCard(report) {
  const w = 56;
  const line = (s) => `│ ${(s.length > w - 2 ? s.slice(0, w - 5) + "..." : s).padEnd(w - 2)} │`;
  const top = `┌${"─".repeat(w)}┐`;
  const mid = `├${"─".repeat(w)}┤`;
  const bot = `└${"─".repeat(w)}┘`;
  const verdict = report.verdict.status.toUpperCase();
  const p95 = report.metrics.duration_p95_ms?.value ?? 0;

  console.log(top);
  console.log(line("nanoHarness evaluation card"));
  console.log(mid);
  console.log(line(`Product ${report.manifest.product_version} · harness ${report.manifest.harness_version}`));
  console.log(line(`Verdict ${verdict} · ${report.verdict.release_gate}`));
  console.log(mid);
  console.log(line("Blocking"));
  for (const midId of report.card.blocking_section) {
    const m = report.metrics[midId];
    if (!m) continue;
    const val =
      m.value == null ? "—" : m.unit === "milliseconds" ? `${m.value}ms` : `${(Number(m.value) * 100).toFixed(0)}%`;
    const tgt =
      m.target == null
        ? ""
        : m.unit === "milliseconds"
          ? ` (target ${m.target}ms)`
          : ` (target ${(Number(m.target) * 100).toFixed(0)}%)`;
    const short = midId.length > 26 ? `${midId.slice(0, 24)}..` : midId;
    console.log(line(`  ${short.padEnd(28)}${val}${tgt}`));
  }
  console.log(mid);
  console.log(line("Report"));
  console.log(line(`  duration_p95_ms            ${p95}ms`));
  console.log(line(`  suite ${report.suites[0].id}  ${report.suites[0].status}`));
  console.log(bot);
  if (report.verdict.blocking_failures.length) {
    console.error(report.verdict.summary);
    for (const m of report.suites[0].members.filter((x) => x.status !== "pass")) {
      console.error(`  failed: ${m.id}`);
      if (m.message) console.error(m.message);
    }
  }
}

function main() {
  const pkg = readPackageJson();
  const metricsDoc = loadYaml("evals/metrics.yaml");
  const claimsDoc = loadYaml("evals/claims.yaml");

  const contractSuite = runContractSuite();
  const assuranceSuite = plannedAssuranceSuite();
  const { metrics, phaseMetrics } = buildMetrics(contractSuite, metricsDoc);
  const verdict = buildVerdict(metrics, phaseMetrics);
  const claims = buildClaimStatuses(contractSuite, claimsDoc);

  const git = gitInfo();
  const report = {
    schema: "nanoharness-eval/v1",
    run_id: newRunId(),
    generated_at: new Date().toISOString(),
    manifest: {
      harness_version: HARNESS_VERSION,
      product_version: pkg.version,
      environment: environmentManifest(),
      suite_ids: [contractSuite.id, assuranceSuite.id],
      ...(git ? { git } : {}),
    },
    verdict,
    metrics,
    suites: [contractSuite, assuranceSuite],
    claims,
    card: {
      blocking_section: phaseMetrics.filter((id) => metrics[id]?.blocking),
      report_section: ["duration_p95_ms"],
    },
  };

  const jsonRel = `evals/results/${pkg.version}.json`;
  writeRepoFile(jsonRel, `${JSON.stringify(report, null, 2)}\n`);
  writeRepoFile("evals/junit.xml", buildJUnit(contractSuite));
  writeRepoFile("evals/summary.md", buildSummaryMd(report));

  printCard(report);
  console.log(`Wrote ${jsonRel}, evals/junit.xml, evals/summary.md (cwd ${repoRoot()})`);

  process.exit(verdict.status === "pass" ? 0 : 1);
}

main();