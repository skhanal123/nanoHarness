#!/usr/bin/env node
/**
 * LLM review of an L4 run → review.json (excels/struggles, finding, promotion hint).
 * Requires: run bundle (manifest + cli.*), API key, npm run build.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  extractObservableFromTaskMd,
  findTaskDir,
  loadCampaign,
  loadTaskFromDir,
  resolveRunDir,
} from "./l4-lib.mjs";
import {
  buildReviewUserMessage,
  formatToolCallIndex,
  parseReviewJson,
  REVIEW_SCHEMA,
  validateReview,
} from "./l4-review-lib.mjs";
import { runExternalL4Reviewer } from "./l4-external-reviewer.mjs";
import {
  ensureToolOutputStore,
  formatReviewConversation,
  splitCliCapture,
} from "./l4-transcript-split.mjs";
import { loadEvalDotenv, resolveLlmProviderConfig } from "./llm-lib.mjs";
import { applyReviewToResultsMd } from "./l4-results-lib.mjs";

function parseArgs(argv) {
  /** @type {{ bank: string, task?: string, run?: string, skipResultsMd: boolean }} */
  const out = { bank: "evals/l4-local", skipResultsMd: false };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--bank" && argv[i + 1]) out.bank = argv[++i];
    else if (a === "--task" && argv[i + 1]) out.task = argv[++i];
    else if (a === "--run" && argv[i + 1]) out.run = argv[++i];
    else if (a === "--no-update-results") out.skipResultsMd = true;
    else if (!a.startsWith("-") && /^T\d+$/i.test(a)) out.task = a.toUpperCase();
    else if (a === "--help" || a === "-h") {
      console.log(`analyze-l4-llm — LLM L4 review (report-only)

  node scripts/eval/analyze-l4-llm.mjs --task T001 [--run <id>] [--bank evals/l4-local]

Env (optional; separate external judge, not nhr runAgent):
  NHR_L4_REVIEW_PROVIDER, NHR_L4_REVIEW_MODEL
  NHR_L4_REVIEW_MAX_TURNS, NHR_L4_REVIEW_READ_CHARS
  Pass --no-update-results to skip writing tasks/.../results.md
Fallback: campaign.yaml review: block, then campaign.model
`);
      process.exit(0);
    }
  }
  if (!out.task) {
    console.error("analyze-l4-llm: missing --task T001");
    process.exit(1);
  }
  return out;
}

/** @param {string} runDir */
function formatWorkspaceGroundTruth(runDir) {
  const prePath = join(runDir, "workspace.git-status.pre");
  const postPath = join(runDir, "workspace.git-status");
  const pre = existsSync(prePath) ? readFileSync(prePath, "utf8").trim() : "";
  const post = existsSync(postPath) ? readFileSync(postPath, "utf8").trim() : "";
  if (!pre && !post) return "(no git porcelain captured)";
  const parts = [];
  if (pre || existsSync(prePath)) {
    parts.push(`pre-run:\n${pre || "(clean)"}`);
  }
  if (post || existsSync(postPath)) {
    parts.push(`post-run:\n${post || "(clean)"}`);
  }
  return parts.join("\n\n");
}

const opts = parseArgs(process.argv);
const { doc: campaign } = loadCampaign(opts.bank);
const taskDir = findTaskDir(opts.bank, opts.task);
const runDir = resolveRunDir(join(taskDir, "runs"), opts.run);

const taskMdPath = join(taskDir, "task.md");
const taskMd = existsSync(taskMdPath) ? readFileSync(taskMdPath, "utf8") : "";
const { doc: task, prompt } = loadTaskFromDir(taskDir);
const observable = extractObservableFromTaskMd(taskMd);

const stdout = readFileSync(join(runDir, "cli.stdout.txt"), "utf8");
const stderr = readFileSync(join(runDir, "cli.stderr.txt"), "utf8");
const split = splitCliCapture(`${stdout}\n${stderr}`);
const conversation = formatReviewConversation(prompt, split, stderr);
const { dir: toolOutputsDir, manifest: toolManifest } = ensureToolOutputStore(runDir);

const manifest = JSON.parse(readFileSync(join(runDir, "manifest.json"), "utf8"));
const workspaceGroundTruth = formatWorkspaceGroundTruth(runDir);

const expectPath = join(taskDir, "expect.yaml");
const expectYaml = existsSync(expectPath) ? readFileSync(expectPath, "utf8") : "";

await loadEvalDotenv();
const reviewCfg = campaign.review ?? {};
const providerOverrides = {
  provider:
    process.env.NHR_L4_REVIEW_PROVIDER ??
    reviewCfg.provider ??
    process.env.NHR_EVAL_LLM_PROVIDER,
  model:
    process.env.NHR_L4_REVIEW_MODEL ??
    reviewCfg.model ??
    process.env.NHR_EVAL_LLM_MODEL,
};
if (!providerOverrides.provider) {
  providerOverrides.provider = campaign.model?.provider;
}
if (!providerOverrides.model) {
  providerOverrides.model = campaign.model?.model;
}

const { provider, model, hasKey, providerId } = await resolveLlmProviderConfig(
  providerOverrides,
);
if (!hasKey || !provider) {
  console.error(
    `analyze-l4-llm: missing API key for review provider ${providerId ?? providerOverrides.provider}`,
  );
  process.exit(1);
}

const userMessage = buildReviewUserMessage({
  taskId: task.id ?? opts.task,
  taskClass: task.class,
  mode: task.mode ?? manifest.mode,
  userPrompt: prompt,
  successObservable: observable,
  manifestJson: manifest,
  expectYaml,
  workspaceGroundTruth,
  conversation,
  toolCallIndex: formatToolCallIndex(toolManifest),
});

const started = performance.now();
const { text: rawReply, tool_reads } = await runExternalL4Reviewer({
  provider,
  model,
  userMessage,
  toolOutputsDir,
});
const duration_ms = Math.round(performance.now() - started);

let parsed;
try {
  parsed = parseReviewJson(rawReply);
} catch (e) {
  const failPath = join(runDir, "review.raw.txt");
  writeFileSync(failPath, rawReply, "utf8");
  console.error(`analyze-l4-llm: JSON parse failed; wrote ${failPath}`);
  throw e;
}

const validationErrors = validateReview(parsed);
const review = {
  ...parsed,
  meta: {
    schema: REVIEW_SCHEMA,
    reviewer_kind: "external",
    reviewer_provider: providerId ?? provider.name,
    reviewer_model: model,
    duration_ms,
    review_prompt_mode: "conversation_plus_tool_reads",
    tool_calls_indexed: toolManifest.length,
    tool_reads,
    conversation_chars: conversation.length,
    at: new Date().toISOString(),
    validation_errors: validationErrors,
  },
};

writeFileSync(join(runDir, "review.json"), JSON.stringify(review, null, 2), "utf8");
writeFileSync(join(runDir, "review.raw.txt"), rawReply, "utf8");

const resultsPath = join(taskDir, "results.md");
if (!opts.skipResultsMd && existsSync(resultsPath)) {
  applyReviewToResultsMd(resultsPath, {
    manifest,
    review,
    runId: manifest.run_id ?? runDir.split(/[/\\]/).pop(),
  });
  console.log(`Updated ${resultsPath}`);
} else if (!opts.skipResultsMd) {
  console.warn(`analyze-l4-llm: missing ${resultsPath} — skipped results.md update`);
}

console.log(JSON.stringify(review, null, 2));
console.log(`\nWrote ${join(runDir, "review.json")}`);
if (validationErrors.length) {
  console.warn("validation warnings:", validationErrors.join("; "));
}