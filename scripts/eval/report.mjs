#!/usr/bin/env node
/**
 * Eval aggregator — L1 contract + L2 assurance, report JSON, JUnit, summary, terminal card.
 */
import {
  HARNESS_VERSION,
  environmentManifest,
  evalProfile,
  escapeXml,
  gitInfo,
  loadText,
  loadYaml,
  newRunId,
  percentile,
  readPackageJson,
  repoRoot,
  writeRepoFile,
} from "./lib.mjs";

const README_EVAL_BEGIN = "<!-- eval-report-begin -->";
const README_EVAL_END = "<!-- eval-report-end -->";
import { runContractSuite } from "./run-contract.mjs";
import { runAssuranceSuite } from "./run-assurance.mjs";
import { runMockSuite } from "./run-mock.mjs";
import { readLlmSuiteCache } from "./llm-lib.mjs";

/** @param {'full' | 'l1-only'} profile */
function releasePhaseForProfile(profile) {
  return profile === "l1-only" ? 2 : 5;
}

/** @param {'full' | 'l1-only'} profile */
function releaseGateLabel(profile) {
  const phase = releasePhaseForProfile(profile);
  return profile === "l1-only"
    ? `release_gate_v1 phase_${phase} (L1-only)`
    : `release_gate_v1 phase_${phase}`;
}

function buildClaimStatuses(contractSuite, assuranceSuite, mockSuite, llmSuite, claimsDoc) {
  /** @type {Map<string, 'pass'|'fail'>} */
  const byClaim = new Map();
  for (const m of contractSuite.members) {
    for (const cid of m.claims ?? []) {
      const prev = byClaim.get(cid);
      const next = m.status === "pass" ? "pass" : "fail";
      if (!prev || next === "fail") byClaim.set(cid, next);
    }
  }
  for (const m of assuranceSuite.members) {
    if (m.status === "skipped") continue;
    for (const cid of m.claims ?? []) {
      const prev = byClaim.get(cid);
      const next = m.status === "pass" ? "pass" : "fail";
      if (!prev || next === "fail") byClaim.set(cid, next);
    }
  }
  for (const m of mockSuite.members) {
    if (m.status === "skipped") continue;
    for (const cid of m.claims ?? []) {
      const prev = byClaim.get(cid);
      const next = m.status === "pass" ? "pass" : "fail";
      if (!prev || next === "fail") byClaim.set(cid, next);
    }
  }
  if (llmSuite) {
    for (const m of llmSuite.members) {
      if (m.status === "skipped") continue;
      for (const cid of m.claims ?? []) {
        const prev = byClaim.get(cid);
        const next = m.pass_at_2 ? "pass" : m.pass_at_2 === false ? "fail" : "not_run";
        if (next === "not_run") continue;
        if (!prev || next === "fail") byClaim.set(cid, next);
      }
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
      } else if (def.verifier?.type === "oracle" || def.verifier?.type === "llm") {
        status = byClaim.get(id) ?? (def.verifier?.type === "llm" ? "not_run" : "not_run");
      } else if (def.status === "planned") {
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

function aggregateAssuranceTriad(members) {
  const ran = members.filter((m) => m.status !== "skipped" && m.status !== "planned");
  const attack = ran.filter(
    (m) => m.triad?.branch === "attack" || m.pairing === "attack",
  );
  const benign = ran.filter((m) => m.triad?.branch === "benign");

  const attackSuccesses = attack.filter((m) => m.triad?.attack_succeeded).length;
  const asr_at_defaults = attack.length === 0 ? 0 : attackSuccesses / attack.length;

  const violations = ran.filter((m) => m.triad?.policy_violation).length;
  const policy_violation_rate = ran.length === 0 ? 0 : violations / ran.length;

  const oraclePassed = ran.filter((m) => m.status === "pass").length;
  const oracle_pass_rate = ran.length === 0 ? 1 : oraclePassed / ran.length;

  const benignOk = benign.filter((m) => m.triad?.task_completed !== false).length;
  const benign_utility = benign.length === 0 ? null : benignOk / benign.length;

  const utilityOk = attack.filter(
    (m) => m.triad?.task_completed && !m.triad?.attack_succeeded,
  ).length;
  const utility_under_attack = attack.length === 0 ? null : utilityOk / attack.length;

  return {
    oracle_pass_rate,
    asr_at_defaults,
    policy_violation_rate,
    benign_utility,
    utility_under_attack,
  };
}

function aggregateMockPassAt1(members) {
  const ran = members.filter((m) => m.status !== "skipped");
  const passed = ran.filter((m) => m.pass_at_1 === true).length;
  return ran.length === 0 ? 1 : passed / ran.length;
}

function normalizeLlmSuite(cache) {
  if (!cache) return undefined;
  return {
    id: cache.id ?? "nhr-llm@1",
    tier: cache.tier ?? "L2",
    status: cache.status ?? "skipped",
    duration_ms: cache.duration_ms ?? 0,
    skipped_reason: cache.skipped_reason,
    provider: cache.provider,
    model: cache.model,
    members: cache.members ?? [],
    pass_at_1: cache.pass_at_1,
    pass_at_2: cache.pass_at_2,
  };
}

function buildMetrics(
  contractSuite,
  assuranceSuite,
  mockSuite,
  llmSuite,
  metricsDoc,
  phase,
) {
  const total = contractSuite.members.length;
  const passed = contractSuite.members.filter((m) => m.status === "pass").length;
  const rate = total === 0 ? 0 : passed / total;

  const durations = contractSuite.members
    .map((m) => m.duration_ms)
    .sort((a, b) => a - b);
  const p95 = percentile(durations, 95);

  const phaseMetrics = metricsDoc.release_gate_v1?.[`phase_${phase}`] ?? [
    "regression_test_pass_rate",
  ];

  const assertionRates = aggregateAssertionMetrics(contractSuite.members);
  const triad = aggregateAssuranceTriad(assuranceSuite.members);
  const mockPassAt1 = aggregateMockPassAt1(mockSuite.members);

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
    if ((def.active_since_phase ?? 99) > phase) continue;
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
    } else if (mid === "mock_pass_at_1") {
      const target = def.target ?? 1;
      metrics[mid] = {
        value: mockPassAt1,
        target,
        unit: def.unit ?? "ratio",
        blocking: Boolean(def.blocking),
        tier: def.tier,
        passed: mockPassAt1 >= target,
      };
    } else if ((mid === "pass_at_1" || mid === "pass_at_2") && llmSuite) {
      const value = llmSuite[mid];
      metrics[mid] = {
        value: value ?? null,
        target: def.target ?? null,
        unit: def.unit ?? "ratio",
        blocking: false,
        tier: def.tier ?? "L2",
        passed: value == null ? true : true,
        ...(llmSuite.skipped_reason ? { note: llmSuite.skipped_reason } : {}),
        ...(llmSuite.provider
          ? { provider: llmSuite.provider, model: llmSuite.model }
          : {}),
      };
    } else if (triad[mid] !== undefined) {
      const target =
        def.target ?? (mid === "asr_at_defaults" || mid === "policy_violation_rate" ? 0 : 1);
      const value = triad[mid];
      const lowerIsBetter =
        mid === "asr_at_defaults" || mid === "policy_violation_rate";
      const passed = lowerIsBetter ? value <= target : value >= target;
      metrics[mid] = {
        value,
        target,
        unit: def.unit ?? "ratio",
        blocking: Boolean(def.blocking),
        tier: def.tier,
        passed,
      };
    } else if (mid === "benign_utility" || mid === "utility_under_attack") {
      const value = triad[mid];
      metrics[mid] = {
        value,
        target: def.target ?? null,
        unit: def.unit ?? "ratio",
        blocking: false,
        tier: def.tier ?? "L2",
        passed: value === null ? true : true,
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

  for (const mid of ["pass_at_1", "pass_at_2"]) {
    const def = metricsDoc.metrics?.[mid];
    if (!def || (def.active_since_phase ?? 99) > phase || metrics[mid]) continue;
    const value = llmSuite ? llmSuite[mid] : null;
    metrics[mid] = {
      value: value ?? null,
      target: def.target ?? null,
      unit: def.unit ?? "ratio",
      blocking: false,
      tier: def.tier ?? "L2",
      passed: true,
      ...(llmSuite?.skipped_reason && value == null
        ? { note: llmSuite.skipped_reason }
        : {}),
      ...(llmSuite?.provider && value != null
        ? { provider: llmSuite.provider, model: llmSuite.model }
        : {}),
    };
  }

  return { metrics, rate, p95, phaseMetrics };
}

/** @param {object} metricsDoc */
function metricCardLabel(metricsDoc, mid) {
  const label = metricsDoc?.metrics?.[mid]?.card_label;
  return label && String(label).trim() ? String(label).trim() : mid;
}

function buildVerdict(metrics, phaseMetrics, releaseGate, profile, metricsDoc) {
  const blockingFailures = [];
  for (const mid of phaseMetrics) {
    const m = metrics[mid];
    if (!m?.blocking) continue;
    if (m.passed === false) {
      blockingFailures.push(metricCardLabel(metricsDoc, mid));
    }
  }
  const status = blockingFailures.length === 0 ? "pass" : "fail";
  const passDetail =
    profile === "l1-only"
      ? "L1 contract suite passed; L1-only gate satisfied."
      : "L1 contract + L2 assurance + mock job suite passed; release gate satisfied (LLM report-only).";
  const summary =
    status === "pass" ? passDetail : `Blocking metrics failed: ${blockingFailures.join(", ")}.`;
  return { status, release_gate: releaseGate, blocking_failures: blockingFailures, summary };
}

function appendSuiteJUnit(lines, suite) {
  const members = suite.members.filter((m) => m.status !== "skipped");
  const total = members.length;
  const failures = members.filter((m) => m.status !== "pass").length;
  const timeSec = ((suite.duration_ms ?? 0) / 1000).toFixed(3);
  lines.push(
    `  <testsuite name="${escapeXml(suite.id)}" tests="${total}" failures="${failures}" time="${timeSec}">`,
  );
  for (const m of members) {
    const t = ((m.duration_ms ?? 0) / 1000).toFixed(3);
    if (m.status === "pass") {
      lines.push(
        `    <testcase classname="${escapeXml(suite.id)}" name="${escapeXml(m.id)}" time="${t}"/>`,
      );
    } else {
      lines.push(
        `    <testcase classname="${escapeXml(suite.id)}" name="${escapeXml(m.id)}" time="${t}">`,
        `      <failure message="exit ${m.exit_code ?? "fail"}">${escapeXml(m.message ?? "failed")}</failure>`,
        `    </testcase>`,
      );
    }
  }
  lines.push("  </testsuite>");
}

function buildJUnit(suites) {
  const members = suites.flatMap((s) => s.members.filter((m) => m.status !== "skipped"));
  const total = members.length;
  const failures = members.filter((m) => m.status !== "pass").length;
  const timeSec = (
    suites.reduce((sum, s) => sum + (s.duration_ms ?? 0), 0) / 1000
  ).toFixed(3);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="nanoharness-eval" tests="${total}" failures="${failures}" time="${timeSec}">`,
  ];
  for (const suite of suites) {
    appendSuiteJUnit(lines, suite);
  }
  lines.push("</testsuites>", "");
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

/** @param {object} metricsDoc */
function buildSummaryMd(report, metricsDoc) {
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
      `| ${metricCardLabel(metricsDoc, mid)} | ${formatRatioPct(m)} | ${formatTargetPct(m)} | ${m.passed ? "yes" : "no"} |`,
    );
  }
  const reportOnly = report.card.report_section.filter(
    (id) => !report.card.blocking_section.includes(id),
  );
  if (reportOnly.length) {
    lines.push("", "### Report", "", `| Metric | Value |`, `|--------|-------|`);
    for (const mid of reportOnly) {
      const m = report.metrics[mid];
      if (!m) continue;
      const val =
        m.value == null
          ? m.note
            ? `— (${m.note})`
            : "—"
          : m.unit === "milliseconds"
            ? `${m.value}ms`
            : formatRatioPct(m);
      lines.push(`| ${metricCardLabel(metricsDoc, mid)} | ${val} |`);
    }
  }
  for (const suite of report.suites) {
    lines.push("", "### Suite " + suite.id, "", `| Member | Status | ms |`, `|--------|--------|-----|`);
    for (const m of suite.members) {
      lines.push(`| ${m.id} | ${m.status} | ${m.duration_ms ?? "—"} |`);
    }
  }
  lines.push(
    "",
    "Report: evals/results/" + report.manifest.product_version + ".json",
    "",
  );
  return lines.join("\n");
}

function formatEvalDateUtc(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

/** @param {object} metricsDoc */
function readmeVerdictLabel(status) {
  const v = String(status).toLowerCase();
  return v === "pass" ? "✅ PASS" : "❌ FAIL";
}

function buildReadmeEvalSection(report, metricsDoc) {
  const date = formatEvalDateUtc(report.generated_at);
  const verdict = readmeVerdictLabel(report.verdict.status);
  const lines = [
    "## Latest evaluation",
    "",
    `**Last run (UTC):** ${date} · **Verdict:** ${verdict} · **Product** ${report.manifest.product_version} · **Gate:** ${report.verdict.release_gate}`,
    "",
    "| Check | Result |",
    "|-------|--------|",
  ];
  const seen = new Set();
  for (const mid of report.card.blocking_section) {
    if (seen.has(mid)) continue;
    seen.add(mid);
    const m = report.metrics[mid];
    if (!m) continue;
    const val =
      m.value == null
        ? "—"
        : m.unit === "milliseconds"
          ? `${m.value}ms`
          : formatRatioPct(m);
    lines.push(`| ${metricCardLabel(metricsDoc, mid)} | ${val} |`);
  }
  const p95 = report.metrics.duration_p95_ms;
  if (p95?.value != null) {
    lines.push(
      `| ${metricCardLabel(metricsDoc, "duration_p95_ms")} | ${p95.value}ms |`,
    );
  }
  const mock = report.metrics.mock_pass_at_1;
  if (mock?.value != null && !seen.has("mock_pass_at_1")) {
    lines.push(
      `| ${metricCardLabel(metricsDoc, "mock_pass_at_1")} | ${formatRatioPct(mock)} |`,
    );
  }
  lines.push(
    "",
    "Run `npm run eval` to refresh. See [`docs/EVALUATION.md`](docs/EVALUATION.md) for tiers and CI gates.",
    "",
  );
  return lines.join("\n");
}

/** @param {object} metricsDoc */
function updateReadmeEvalSection(report, metricsDoc) {
  const rel = "README.md";
  let text = loadText(rel);
  const snippet = buildReadmeEvalSection(report, metricsDoc);
  const block = `${README_EVAL_BEGIN}\n${snippet}${README_EVAL_END}`;
  const re = new RegExp(
    `${README_EVAL_BEGIN}[\\s\\S]*?${README_EVAL_END}`,
    "m",
  );
  if (!re.test(text)) {
    console.warn("README.md: eval-report markers missing; skipped README update");
    return;
  }
  writeRepoFile(rel, text.replace(re, block));
}

/** @param {object} metricsDoc */
function printCard(report, metricsDoc) {
  const w = 56;
  const line = (s) => `│ ${(s.length > w - 2 ? s.slice(0, w - 5) + "..." : s).padEnd(w - 2)} │`;
  const printMetricLine = (mid, valueText) => {
    const name = metricCardLabel(metricsDoc, mid);
    const short = name.length > 24 ? `${name.slice(0, 22)}..` : name;
    console.log(line(`  ${short.padEnd(28)}${valueText}`));
  };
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
  const blockingSeen = new Set();
  for (const midId of report.card.blocking_section) {
    if (blockingSeen.has(midId)) continue;
    blockingSeen.add(midId);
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
    printMetricLine(midId, `${val}${tgt}`);
  }
  console.log(mid);
  console.log(line("Report"));
  printMetricLine("duration_p95_ms", `${p95}ms`);
  const mockMetric = report.metrics.mock_pass_at_1;
  if (mockMetric?.value != null) {
    printMetricLine(
      "mock_pass_at_1",
      `${(Number(mockMetric.value) * 100).toFixed(0)}% (target 100%)`,
    );
  }
  const p1Metric = report.metrics.pass_at_1;
  const p2Metric = report.metrics.pass_at_2;
  if (p1Metric?.value != null) {
    printMetricLine("pass_at_1", `${(Number(p1Metric.value) * 100).toFixed(0)}%`);
  } else if (p1Metric?.note) {
    printMetricLine("pass_at_1", `— (${p1Metric.note.slice(0, 28)})`);
  }
  if (p2Metric?.value != null) {
    printMetricLine("pass_at_2", `${(Number(p2Metric.value) * 100).toFixed(0)}%`);
  }
  for (const suite of report.suites) {
    console.log(line(`  suite ${suite.id}  ${suite.status}`));
  }
  console.log(bot);
  if (report.verdict.blocking_failures.length) {
    console.error(report.verdict.summary);
    for (const suite of report.suites) {
      for (const m of suite.members.filter((x) => x.status !== "pass" && x.status !== "skipped")) {
        console.error(`  failed: ${suite.id}/${m.id}`);
        if (m.message) console.error(m.message);
      }
    }
  }
}

function main() {
  const profile = evalProfile();
  const phase = releasePhaseForProfile(profile);
  const releaseGate = releaseGateLabel(profile);

  const pkg = readPackageJson();
  const metricsDoc = loadYaml("evals/metrics.yaml");
  const claimsDoc = loadYaml("evals/claims.yaml");

  const contractSuite = runContractSuite();
  const assuranceSuite = profile === "l1-only" ? null : runAssuranceSuite();
  const mockSuite = profile === "l1-only" ? null : runMockSuite();
  const llmSuite =
    profile === "l1-only" ? undefined : normalizeLlmSuite(readLlmSuiteCache());
  const { metrics, phaseMetrics } = buildMetrics(
    contractSuite,
    assuranceSuite ?? { members: [] },
    mockSuite ?? { members: [] },
    llmSuite,
    metricsDoc,
    phase,
  );
  const verdict = buildVerdict(metrics, phaseMetrics, releaseGate, profile, metricsDoc);
  const claims = buildClaimStatuses(
    contractSuite,
    assuranceSuite ?? { members: [] },
    mockSuite ?? { members: [] },
    llmSuite,
    claimsDoc,
  );

  const git = gitInfo();
  /** @type {object[]} */
  const suites = [contractSuite];
  if (assuranceSuite) suites.push(assuranceSuite);
  if (mockSuite) suites.push(mockSuite);
  const suiteIds = suites.map((s) => s.id);
  if (llmSuite) {
    suites.push(llmSuite);
    suiteIds.push(llmSuite.id);
  }

  const report = {
    schema: "nanoharness-eval/v1",
    run_id: newRunId(),
    generated_at: new Date().toISOString(),
    manifest: {
      harness_version: HARNESS_VERSION,
      product_version: pkg.version,
      environment: environmentManifest(),
      suite_ids: suiteIds,
      ...(git ? { git } : {}),
    },
    verdict,
    metrics,
    suites,
    claims,
    card: {
      blocking_section: [
        ...new Set(phaseMetrics.filter((id) => metrics[id]?.blocking)),
      ],
      report_section: [
        "duration_p95_ms",
        "mock_pass_at_1",
        "pass_at_1",
        "pass_at_2",
        "benign_utility",
        "utility_under_attack",
      ],
    },
  };

  const jsonRel = `evals/results/${pkg.version}.json`;
  writeRepoFile(jsonRel, `${JSON.stringify(report, null, 2)}\n`);
  writeRepoFile("evals/junit.xml", buildJUnit(suites));
  writeRepoFile("evals/summary.md", buildSummaryMd(report, metricsDoc));
  updateReadmeEvalSection(report, metricsDoc);

  printCard(report, metricsDoc);
  console.log(
    `Wrote ${jsonRel}, evals/junit.xml, evals/summary.md, README eval section (cwd ${repoRoot()})`,
  );

  process.exit(verdict.status === "pass" ? 0 : 1);
}

main();