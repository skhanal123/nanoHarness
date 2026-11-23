#!/usr/bin/env node
/** Smoke tests for US-L5 / US-L6 / US-L10 — ask_user tool, policy, and REPL prompt parsing. */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const policyModule = pathToFileURL(join(root, "dist/agent/policy.js")).href;
const metaModule = pathToFileURL(join(root, "dist/tools/meta.js")).href;
const profilesModule = pathToFileURL(join(root, "dist/tools/profiles.js")).href;
const askUserModule = pathToFileURL(join(root, "dist/tools/ask-user.js")).href;
const askPromptModule = pathToFileURL(join(root, "dist/session/ask-user-prompt.js")).href;
const registryModule = pathToFileURL(join(root, "dist/tools/registry.js")).href;

const { defaultPolicyEvaluator, resolvePolicyDecision } = await import(policyModule);
const { toolKind } = await import(metaModule);
const { toolsForProfile } = await import(profilesModule);
const { parseAskUserQuestions } = await import(askUserModule);
const { collectAskUserAnswers, isAskUserSkipLine, formatAskUserSkipRecap } = await import(askPromptModule);
const { AskUserSkippedError } = await import(
  pathToFileURL(join(root, "dist/tools/ask-user-runtime.js")).href
);
const { buildToolset } = await import(registryModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const sampleQuestions = {
  questions: [
    {
      id: "approach",
      prompt: "Which API style?",
      options: [
        { id: "rest", label: "REST" },
        { id: "graphql", label: "GraphQL" },
      ],
    },
  ],
};

const parsed = parseAskUserQuestions(sampleQuestions);
assert(parsed.ok && parsed.questions.length === 1, "parseAskUserQuestions accepts valid payload");

const bad = parseAskUserQuestions({ questions: [{ id: "x", prompt: "?", options: [{ id: "a", label: "A" }] }] });
assert(!bad.ok, "parse rejects single option");

const readOnlyNames = new Set(toolsForProfile("read-only").map((t) => t.name));
assert(readOnlyNames.has("ask_user"), "read-only profile includes ask_user");

const toolset = buildToolset({ profile: "read-only", noBash: true, extensions: [] });
assert(toolset.tools.some((t) => t.name === "ask_user"), "registry exposes ask_user");

const kind = toolKind("ask_user");
assert(kind === "interactive", "ask_user kind is interactive");

const askReq = {
  toolName: "ask_user",
  kind,
  arguments: sampleQuestions,
  sessionMode: "one-shot",
  trust: false,
};

assert(defaultPolicyEvaluator(askReq).action === "deny", "one-shot ask_user denied without trust (US-L6)");

const deny = await resolvePolicyDecision(defaultPolicyEvaluator(askReq), askReq, { trust: false });
assert(deny.resolved === "skip" && deny.outcome === "denied", "resolvePolicy skips ask_user in one-shot");

const replReq = { ...askReq, sessionMode: "repl" };
assert(defaultPolicyEvaluator(replReq).action === "allow", "REPL allows ask_user at policy layer");

const trustReq = { ...askReq, trust: true };
const trustAllow = await resolvePolicyDecision(defaultPolicyEvaluator(trustReq), trustReq, { trust: true });
assert(trustAllow.resolved === "execute", "one-shot --trust allows ask_user policy");

let askIndex = 0;
const scriptedAnswers = ["1", "other: custom"];
const answers = await collectAskUserAnswers(
  [
    {
      id: "a",
      prompt: "Pick one",
      options: [
        { id: "one", label: "One" },
        { id: "two", label: "Two" },
      ],
    },
    {
      id: "b",
      prompt: "Free text",
      options: [
        { id: "x", label: "X" },
        { id: "y", label: "Y" },
      ],
      allowOther: true,
    },
  ],
  async () => scriptedAnswers[askIndex++] ?? "",
);
assert(answers[0]?.selected[0] === "one", "REPL path collects numbered choice");
assert(answers[1]?.other === "custom", "REPL path collects other: free text");

assert(isAskUserSkipLine("skip") && isAskUserSkipLine("/cancel"), "skip line detection");

const skipQuestions = [
  {
    id: "first",
    prompt: "Answered",
    options: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
  },
  {
    id: "only",
    prompt: "Never answered",
    options: [
      { id: "x", label: "X" },
      { id: "y", label: "Y" },
    ],
  },
];

assert(
  formatAskUserSkipRecap(skipQuestions[1]).includes("Never answered") &&
    formatAskUserSkipRecap(skipQuestions[1]).includes("X, Y"),
  "skip recap mentions prompt and labels",
);

let skipErr;
try {
  let n = 0;
  await collectAskUserAnswers(skipQuestions, async () => (n++ === 0 ? "1" : "skip"));
} catch (e) {
  skipErr = e;
}
assert(skipErr instanceof AskUserSkippedError, "skip aborts collectAskUserAnswers with AskUserSkippedError");
assert(skipErr.context.atIndex === 1, "skip at second question");
assert(
  skipErr.context.dismissed.length === 1 && skipErr.context.dismissed[0].id === "only",
  "dismissed contains unanswered tail only",
);

if (failures.length) {
  console.error("smoke-ask-user failures:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log("smoke-ask-user: ok");