#!/usr/bin/env node
/**
 * Sync LLM review + run manifest into task results.md.
 */
import { readFileSync, writeFileSync } from "node:fs";

/** @param {object} manifest */
export function formatRunFlags(manifest) {
  const argv = manifest.argv ?? [];
  const v = manifest.nhr_version ?? "?";
  let prof = "workspace";
  if (argv.includes("read-only")) prof = "read-only";
  else if (argv.includes("full")) prof = "full";
  const pi = argv.indexOf("--profile");
  if (pi >= 0 && argv[pi + 1]) prof = argv[pi + 1];
  const mi = argv.indexOf("--model");
  const model = mi >= 0 ? argv[mi + 1] : "";
  return [v, prof, model].filter(Boolean).join(" · ");
}

/** @param {object} review */
export function formatShortOutcome(review) {
  const signal = review.campaign_signal ?? "inconclusive";
  const gist =
    review.summary?.trim() ||
    review.finding?.split(/(?<=[.!?])\s+/)[0]?.trim() ||
    "—";
  return `**${signal}** — ${gist}`;
}

/**
 * @param {string} markdown
 * @param {string} row
 */
function upsertTableRow(markdown, row) {
  const placeholder = /^\| \| one-shot \|.*\| `runs\/` \|/m;
  if (placeholder.test(markdown)) {
    return markdown.replace(placeholder, row);
  }
  const runRef = row.match(/`runs\/([^/`]+)\/`/)?.[1];
  if (runRef) {
    const existing = new RegExp(`^\\|[^\\n]*\`runs/${runRef}/\` \\|\\s*$`, "m");
    if (existing.test(markdown)) {
      return markdown.replace(existing, row);
    }
  }
  const findingIdx = markdown.indexOf("**Finding:**");
  const signalIdx = markdown.indexOf("**Signal:**");
  const sectionIdx =
    signalIdx >= 0 ? signalIdx : findingIdx >= 0 ? findingIdx : markdown.length;
  const beforeSection = markdown.slice(0, sectionIdx).trimEnd();
  const afterSection = markdown.slice(sectionIdx);
  if (!beforeSection.includes("|---|")) {
    throw new Error("results.md missing results table");
  }
  return `${beforeSection}\n${row}\n\n${afterSection}`;
}

/**
 * @param {string} markdown
 * @param {{ signal: string, outcome: string, finding: string }} body
 */
function upsertOutcomeSection(markdown, body) {
  const codesIdx = markdown.indexOf("\nCodes:");
  const tail = codesIdx >= 0 ? markdown.slice(codesIdx) : "";
  const head = codesIdx >= 0 ? markdown.slice(0, codesIdx) : markdown;
  const headerMatch = head.match(/^# Results[^\n]*\n[\s\S]*?\|[-| ]+\|\n/);
  if (!headerMatch) throw new Error("results.md missing table header");
  const tableBlock = headerMatch[0];
  const tableRows = head
    .slice(tableBlock.length)
    .replace(/\*\*(?:Signal|Outcome|Finding):\*\*[\s\S]*$/i, "")
    .trimEnd();
  const rows = tableRows ? `${tableRows}\n` : "";
  return `${tableBlock}${rows}
**Outcome:** ${body.outcome}

**Finding:** ${body.finding}
${tail.startsWith("\n") ? "" : "\n"}${tail}`.replace(/\n{3,}/g, "\n\n");
}

/**
 * @param {string} resultsPath
 * @param {{ manifest: object, review: object, runId: string }} input
 */
export function applyReviewToResultsMd(resultsPath, input) {
  const { manifest, review, runId } = input;
  const md = readFileSync(resultsPath, "utf8");
  const date = (manifest.at ?? review.meta?.at ?? "").slice(0, 10) || "—";
  const code =
    review.failure_code == null || review.failure_code === ""
      ? "—"
      : String(review.failure_code);
  const row = `| ${date} | ${manifest.mode ?? "one-shot"} | ${formatRunFlags(manifest)} | ${review.success} | ${review.acceptable} | ${code} | 0 | \`runs/${runId}/\` |`;

  let next = upsertTableRow(md, row);
  const signal = review.campaign_signal ?? "inconclusive";
  const finding = review.finding?.trim() || "—";
  next = upsertOutcomeSection(next, {
    signal,
    outcome: formatShortOutcome(review),
    finding,
  });
  writeFileSync(resultsPath, next.endsWith("\n") ? next : `${next}\n`, "utf8");
}