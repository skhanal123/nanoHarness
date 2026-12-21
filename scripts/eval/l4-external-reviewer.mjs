#!/usr/bin/env node
/**
 * L4 LLM judge — direct provider.stream() with optional read_tool_output (not nhr runAgent).
 */
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { repoRoot } from "./lib.mjs";
import { REVIEW_SYSTEM } from "./l4-review-lib.mjs";
import { readStoredToolOutput } from "./l4-transcript-split.mjs";

/**
 * @param {string} toolOutputsDir
 */
export function createL4ReviewReadTool(toolOutputsDir) {
  const defaultMax = Number(process.env.NHR_L4_REVIEW_READ_CHARS ?? 24_000);
  return {
    name: "read_tool_output",
    description:
      "Load the full captured stdout tool-result for one agent tool call (1-based index). Use only when the conversation trace is not enough to grade the run.",
    parameters: {
      type: "object",
      properties: {
        index: {
          type: "integer",
          description: "Tool call number from the index table",
          minimum: 1,
        },
        max_chars: {
          type: "integer",
          description: "Optional cap on returned result text",
        },
      },
      required: ["index"],
    },
    kind: "read",
    execute: async (args) => {
      const index = Number(args.index);
      if (!Number.isFinite(index) || index < 1) {
        return JSON.stringify({ error: "index must be a positive integer" });
      }
      const maxChars = Number(args.max_chars) > 0 ? Number(args.max_chars) : defaultMax;
      const payload = readStoredToolOutput(toolOutputsDir, index, maxChars);
      return JSON.stringify(payload);
    },
  };
}

/**
 * @param {object} opts
 * @param {import('../../dist/types.js').Provider} opts.provider
 * @param {string} opts.model
 * @param {string} opts.userMessage
 * @param {string} [opts.system]
 * @param {string} opts.toolOutputsDir
 */
export async function runExternalL4Reviewer(opts) {
  const system = opts.system ?? REVIEW_SYSTEM;
  const readTool = createL4ReviewReadTool(opts.toolOutputsDir);
  const tools = [readTool];
  /** @type {import('../../dist/types.js').Message[]} */
  const messages = [{ role: "user", content: opts.userMessage }];
  const maxTurns = Number(process.env.NHR_L4_REVIEW_MAX_TURNS ?? 6);
  /** @type {number[]} */
  const tool_reads = [];

  let lastAssistant;
  for (let turn = 1; turn <= maxTurns; turn += 1) {
    let assistant;
    for await (const event of opts.provider.stream({
      messages,
      model: opts.model,
      system,
      tools,
    })) {
      if (event.type === "done") assistant = event.message;
    }
    if (!assistant) throw new Error("L4 reviewer: model returned no assistant message");
    lastAssistant = assistant;
    messages.push(assistant);

    if (assistant.stopReason !== "toolUse") break;

    for (const block of assistant.content) {
      if (block.type !== "toolCall") continue;
      if (block.name !== readTool.name) {
        messages.push({
          role: "toolResult",
          toolCallId: block.id,
          toolName: block.name,
          content: JSON.stringify({ error: `unknown tool ${block.name}` }),
          isError: true,
        });
        continue;
      }
      const raw = await readTool.execute(block.arguments);
      if (!raw.includes('"error"')) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed.index) tool_reads.push(parsed.index);
        } catch {
          /* ignore */
        }
      }
      messages.push({
        role: "toolResult",
        toolCallId: block.id,
        toolName: block.name,
        content: raw,
        isError: raw.includes('"error"'),
      });
    }
  }

  if (!lastAssistant) throw new Error("L4 reviewer: no assistant message");
  const text = lastAssistant.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  return { assistant: lastAssistant, text, tool_reads };
}

/** @param {string} providerId */
export async function getProviderById(providerId) {
  const mod = await import(
    pathToFileURL(join(repoRoot(), "dist/providers/index.js")).href
  );
  return mod.getProvider(providerId);
}