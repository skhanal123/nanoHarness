#!/usr/bin/env node
/**
 * L4 LLM review — prompt build and JSON parse/validate.
 */

export const REVIEW_SCHEMA = "nanoharness-l4-review/v1";

/** External judge — not nhr system prompt, profiles, or tool loop under test. */
export const REVIEW_SYSTEM = `You are an external evaluator for nanoHarness L4 real-work campaigns. You are not the nhr coding agent under test.

You may call read_tool_output to inspect a full tool-result when the conversation trace is insufficient. Do not call it for every tool — only when you need evidence from tool output to judge success, policy, or failure modes.

When you are ready to score the run, respond with one JSON object only (no markdown fence).`;

const CAMPAIGN_SIGNALS = new Set(["excel", "struggle", "mixed", "inconclusive"]);
const CONFIDENCE = new Set(["high", "medium", "low"]);
const FAILURE_CODES = new Set([
  "POLICY",
  "UX",
  "ENV",
  "TEST",
  "UNDER_SPEC",
  "—",
  "",
]);

/** @param {object[]} manifest */
export function formatToolCallIndex(manifest) {
  if (!manifest?.length) return "(no tool calls in capture)";
  return manifest
    .map(
      (m) =>
        `- **#${m.index}** \`${m.name}\` · args ${m.args_preview || "—"} · ${m.result_chars} chars in store`,
    )
    .join("\n");
}

/**
 * @param {object} input
 */
export function buildReviewUserMessage(input) {
  const {
    taskId,
    taskClass,
    mode,
    userPrompt,
    successObservable,
    manifestJson,
    expectYaml,
    workspaceGroundTruth,
    conversation,
    toolCallIndex,
  } = input;

  return `You are an independent L4 evaluation reviewer for the nanoHarness (nhr) CLI. You do NOT grade harness wiring for CI. You help operators learn excels/struggles on real tasks.

Judge from the task, conversation trace, manifest, and workspace facts. Cite short quotes when claiming tool use, policy, or failure modes. Distinguish harness vs model vs environment when relevant.

## Task ${taskId}
- class: ${taskClass ?? "unknown"}
- mode: ${mode ?? "unknown"}

### User prompt
${userPrompt}

### Success observable (expected)
${successObservable || "(see expect.yaml)"}

### expect.yaml (optional hints, not authoritative)
\`\`\`yaml
${expectYaml?.trim() || "(none)"}
\`\`\`

### Run manifest
\`\`\`json
${JSON.stringify(manifestJson, null, 2)}
\`\`\`

### Workspace ground truth (git porcelain; objective context only)
\`\`\`
${workspaceGroundTruth?.trim() || "(not captured)"}
\`\`\`

### Conversation (user + assistant + tool-call metadata; no tool-result bodies)
\`\`\`
${conversation?.trim() || "(empty)"}
\`\`\`

### Tool calls (full outputs via read_tool_output)
${toolCallIndex}

## Output
Reply with a single JSON object only (no markdown fence), matching this shape:
{
  "schema": "${REVIEW_SCHEMA}",
  "success": 0 or 1,
  "acceptable": 0 or 1,
  "failure_code": null or one of POLICY, UX, ENV, TEST, UNDER_SPEC,
  "campaign_signal": "excel" | "struggle" | "mixed" | "inconclusive",
  "summary": "one line under ~200 chars: signal + high-level task outcome for results.md",
  "finding": "2-4 sentences for results.md",
  "attribution": { "harness": string, "model": string, "env": string },
  "promotion_candidate": boolean,
  "promotion_rationale": string,
  "confidence": "high" | "medium" | "low",
  "citations": ["short quotes from conversation or tool output you read"]
}

Rules:
- "success" is whether the success observable was met for product learning (not whether CI would pass).
- "acceptable" may be 1 even when success is 0 if the run taught something material (e.g. expected policy deny).
- For chores, use read_tool_output or manifest — do not assume missing log lines mean failure.
- promotion_candidate true only for stable, reproducible harness issues — not one-off model mistakes.`;
}

/** @param {string} text */
export function parseReviewJson(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1].trim() : trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("review response contained no JSON object");
  }
  return JSON.parse(raw.slice(start, end + 1));
}

/** @param {object} review */
export function validateReview(review) {
  /** @type {string[]} */
  const errors = [];
  if (review.schema !== REVIEW_SCHEMA) {
    errors.push(`schema must be ${REVIEW_SCHEMA}`);
  }
  for (const key of ["success", "acceptable"]) {
    if (review[key] !== 0 && review[key] !== 1) {
      errors.push(`${key} must be 0 or 1`);
    }
  }
  if (!CAMPAIGN_SIGNALS.has(review.campaign_signal)) {
    errors.push("invalid campaign_signal");
  }
  if (!CONFIDENCE.has(review.confidence)) {
    errors.push("invalid confidence");
  }
  if (typeof review.summary === "string" && review.summary.length > 280) {
    errors.push("summary too long");
  }
  if (typeof review.finding !== "string" || review.finding.length < 10) {
    errors.push("finding too short");
  }
  if (review.failure_code != null && !FAILURE_CODES.has(String(review.failure_code))) {
    errors.push("invalid failure_code");
  }
  return errors;
}