#!/usr/bin/env node
/**
 * Split L4 cli capture into conversation (user/assistant + tool metadata)
 * and per-call tool outputs for on-demand review.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SECTION =
  /^(tool-call|args|tool-result|Assistant:|turn:|policy |You:)/;

/**
 * @param {string} text
 * @returns {{ conversationLines: string[], toolCalls: Array<{ name: string, args: string, result: string, policy?: string }> }}
 */
export function splitCliCapture(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  /** @type {string[]} */
  const conversationLines = [];
  /** @type {Array<{ name: string, args: string, result: string, policy?: string }>} */
  const toolCalls = [];
  let pendingName = "";
  let pendingArgs = "";
  /** @type {string[]} */
  let resultBody = [];
  let inResult = false;

  const flushResult = () => {
    if (!pendingName && !resultBody.length) return;
    toolCalls.push({
      name: pendingName || "unknown",
      args: pendingArgs,
      result: resultBody.join("\n"),
    });
    pendingName = "";
    pendingArgs = "";
    resultBody = [];
    inResult = false;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trimStart();

    if (/^tool-call:/.test(trimmed)) {
      flushResult();
      pendingName = trimmed.slice("tool-call:".length).trim();
      conversationLines.push(line);
      i += 1;
      continue;
    }
    if (/^args:/.test(trimmed)) {
      pendingArgs = trimmed.slice("args:".length).trim();
      conversationLines.push(line);
      i += 1;
      continue;
    }
    if (/^tool-result:/.test(trimmed)) {
      inResult = true;
      resultBody = [];
      i += 1;
      continue;
    }
    if (inResult) {
      if (SECTION.test(trimmed)) {
        flushResult();
        continue;
      }
      resultBody.push(line);
      i += 1;
      continue;
    }
    if (/^policy /.test(trimmed)) {
      conversationLines.push(line);
      i += 1;
      continue;
    }
    if (/^Assistant:/.test(trimmed)) {
      conversationLines.push(line);
      i += 1;
      while (i < lines.length) {
        const peek = lines[i];
        if (SECTION.test(peek.trimStart())) break;
        conversationLines.push(peek);
        i += 1;
      }
      continue;
    }
    if (/^turn:/.test(trimmed)) {
      conversationLines.push(line);
      i += 1;
      continue;
    }
    if (/^You:/.test(trimmed)) {
      conversationLines.push(line);
      i += 1;
      while (i < lines.length) {
        const peek = lines[i];
        if (SECTION.test(peek.trimStart())) break;
        conversationLines.push(peek);
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  flushResult();
  return { conversationLines, toolCalls };
}

/**
 * @param {string} userPrompt
 * @param {{ conversationLines: string[] }} split
 * @param {string} [stderr]
 */
export function formatReviewConversation(userPrompt, split, stderr = "") {
  const parts = ["**User**", userPrompt.trim(), ""];
  const body = split.conversationLines.join("\n").trim();
  if (body) {
    parts.push("**Trace (assistant + tool-call metadata; no tool-result bodies)**", body, "");
  } else {
    parts.push("_(no Assistant/tool lines in capture; rely on manifest)_", "");
  }
  const err = stderr.trim();
  if (err) {
    parts.push("**stderr**", err, "");
  }
  return parts.join("\n").trim();
}

/**
 * Write `tool-outputs/manifest.json` and `NNN.json` under runDir.
 * @param {string} runDir
 * @param {ReturnType<splitCliCapture>["toolCalls"]} toolCalls
 */
export function writeToolOutputStore(runDir, toolCalls) {
  const dir = join(runDir, "tool-outputs");
  mkdirSync(dir, { recursive: true });
  /** @type {object[]} */
  const manifest = [];
  toolCalls.forEach((call, idx) => {
    const index = idx + 1;
    const file = `${String(index).padStart(3, "0")}.json`;
    const payload = {
      index,
      name: call.name,
      args: call.args,
      result_chars: call.result.length,
      result: call.result,
    };
    writeFileSync(join(dir, file), JSON.stringify(payload), "utf8");
    manifest.push({
      index,
      name: call.name,
      args_preview: call.args.slice(0, 240),
      result_chars: call.result.length,
      file,
    });
  });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  return { dir, manifest };
}

/**
 * @param {string} runDir
 */
export function ensureToolOutputStore(runDir) {
  const stdout = readFileSync(join(runDir, "cli.stdout.txt"), "utf8");
  const stderr = readFileSync(join(runDir, "cli.stderr.txt"), "utf8");
  const split = splitCliCapture(`${stdout}\n${stderr}`);
  const manifestPath = join(runDir, "tool-outputs", "manifest.json");
  if (existsSync(manifestPath)) {
    return {
      split,
      manifest: JSON.parse(readFileSync(manifestPath, "utf8")),
      dir: join(runDir, "tool-outputs"),
    };
  }
  const stored = writeToolOutputStore(runDir, split.toolCalls);
  return { split, manifest: stored.manifest, dir: stored.dir };
}

/** @param {string} toolOutputsDir @param {number} index @param {number} maxChars */
export function readStoredToolOutput(toolOutputsDir, index, maxChars = 24_000) {
  const manifestPath = join(toolOutputsDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    return { error: "no tool-outputs store in this run" };
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const entry = manifest.find((m) => m.index === index);
  if (!entry) {
    return {
      error: `no tool call #${index}; valid indices 1–${manifest.length}`,
    };
  }
  const raw = JSON.parse(readFileSync(join(toolOutputsDir, entry.file), "utf8"));
  let result = raw.result ?? "";
  let truncated = false;
  if (result.length > maxChars) {
    result = `${result.slice(0, maxChars)}\n… [truncated at ${maxChars} chars; full length ${raw.result_chars}] …`;
    truncated = true;
  }
  return {
    index,
    name: raw.name,
    args: raw.args,
    result,
    truncated,
    result_chars: raw.result_chars,
  };
}