#!/usr/bin/env node
/**
 * L1 contract suite — runs smoke scripts listed in evals/suites.yaml (nhr-contract@1).
 */
import { pathToFileURL } from "node:url";
import { loadYaml, runScript } from "./lib.mjs";

const SUITE_ID = "nhr-contract@1";

export function runContractSuite() {
  const suitesDoc = loadYaml("evals/suites.yaml");
  const suiteDef = suitesDoc.suites[SUITE_ID];
  if (!suiteDef?.members?.length) {
    throw new Error(`${SUITE_ID} has no members in evals/suites.yaml`);
  }

  /** @type {Array<{ id: string, status: string, duration_ms: number, exit_code: number, claims: string[], message?: string }>} */
  const members = [];
  for (const spec of suiteDef.members) {
    const ran = runScript(spec.script, { id: spec.id });
    members.push({
      id: ran.id,
      status: ran.status,
      duration_ms: ran.duration_ms,
      exit_code: ran.exit_code,
      claims: spec.claims ?? [],
      ...(ran.assertions ? { assertions: ran.assertions } : {}),
      ...(ran.message ? { message: ran.message } : {}),
    });
  }

  const failCount = members.filter((m) => m.status !== "pass").length;
  const duration_ms = members.reduce((s, m) => s + m.duration_ms, 0);

  return {
    id: SUITE_ID,
    tier: suiteDef.tier ?? "L1",
    status: failCount === 0 ? "pass" : "fail",
    duration_ms,
    members,
  };
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const suite = runContractSuite();
  for (const m of suite.members) {
    const mark = m.status === "pass" ? "ok" : "FAIL";
    console.log(`  [${mark}] ${m.id} (${m.duration_ms}ms)`);
    if (m.message) console.error(m.message);
  }
  console.log(`${SUITE_ID}: ${suite.status}`);
  process.exit(suite.status === "pass" ? 0 : 1);
}