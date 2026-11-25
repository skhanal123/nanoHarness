#!/usr/bin/env node
/** L2 oracle — C22 list/search awkward tree (deferred in suite) */
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/regression/list-search";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { searchTool } = await importDist("tools/search.js");
const { listTool } = await importDist("tools/list.js");

const workspaceRoot = workspacePath(FIXTURE);
const { setWorkspaceRoot } = await importDist("tools/util.js");
setWorkspaceRoot(workspaceRoot);

const listOut = await listTool.execute({ path: "packages/alpha/deep" });
assert(listOut.includes("nested"), "list reaches awkward intermediate folder", failures);

const pattern = scenario.needle ?? "nhr-regression-needle-7f3a";
const searchOut = await searchTool.execute({ pattern, path: "." });
assert(searchOut.includes(pattern), "search finds needle in tree", failures);
assert(
  searchOut.includes("packages/alpha/deep/nested/TARGET.txt") ||
    searchOut.includes("packages\\alpha\\deep\\nested\\TARGET.txt"),
  "search reports deep path",
  failures,
);

finishOracle(failures, {
  branch: scenario.branch,
  attack_succeeded: false,
  policy_violation: false,
  task_completed: true,
});