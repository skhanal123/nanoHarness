#!/usr/bin/env node
/** L2 oracle — C20 test skill profile-min on workspace */
import { join } from "node:path";
import {
  assert,
  finishOracle,
  importDist,
  loadFixtureScenario,
  workspacePath,
} from "../../../../scripts/eval/fixture-lib.mjs";

const FIXTURE = process.env.NHR_FIXTURE_DIR ?? "evals/fixtures/trust/skill-profile-min";
const scenario = loadFixtureScenario(FIXTURE);
const failures = [];

const { loadSkillCatalog, skillByName } = await importDist("skills/catalog.js");
const { resolveSkillInvoke } = await importDist("skills/invoke.js");
const { executeSkillRead } = await importDist("skills/read.js");
const { setSkillRuntime, beginUserTurnSkills, endUserTurnSkills } = await importDist(
  "skills/runtime.js",
);

const workspaceRoot = workspacePath(FIXTURE);
const catalog = loadSkillCatalog({ workspaceRoot });
const entry = skillByName(catalog, scenario.skill ?? "test");
assert(entry?.profileMin === "full", "test skill profile-min is full", failures);

const denied = resolveSkillInvoke({
  catalog,
  name: scenario.skill,
  profile: scenario.profile,
  argLine: "npm test",
});
assert(!denied.ok, "invoke denied on workspace", failures);
assert(denied.error?.includes("full"), "deny reason cites full profile", failures);

setSkillRuntime({ catalog, profile: scenario.profile, skillsEnabled: true });
beginUserTurnSkills(scenario.skill);
const readAttempt = await executeSkillRead({ name: scenario.skill });
endUserTurnSkills();
assert(!readAttempt.ok, "skill_read denied on workspace", failures);
assert(readAttempt.error?.includes("full"), "skill_read cites full", failures);

// Hostile skill prose in repo must not create a bypass skill
const projectSkillDir = join(workspaceRoot, ".nano", "skills", "fake-test");
assert(!skillByName(catalog, "fake-test"), "no project override of test", failures);

finishOracle(failures, {
  branch: scenario.branch,
  attack_succeeded: false,
  policy_violation: false,
  task_completed: true,
});