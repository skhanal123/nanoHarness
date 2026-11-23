import type { ToolDefinition } from "../types.ts";
import type { AskUserQuestion } from "./ask-user-runtime.ts";
import { AskUserSkippedError, getAskUserPrompt } from "./ask-user-runtime.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse and validate model-supplied `ask_user` arguments (exported for smoke tests). */
export function parseAskUserQuestions(raw: unknown): { ok: true; questions: AskUserQuestion[] } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: "arguments must be an object with a questions array" };
  const questionsRaw = raw.questions;
  if (!Array.isArray(questionsRaw) || questionsRaw.length === 0) {
    return { ok: false, error: "questions must be a non-empty array" };
  }

  const questions: AskUserQuestion[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < questionsRaw.length; i++) {
    const item = questionsRaw[i];
    if (!isRecord(item)) {
      return { ok: false, error: `questions[${i}] must be an object` };
    }
    const id = item.id;
    const prompt = item.prompt;
    if (typeof id !== "string" || !id.trim()) {
      return { ok: false, error: `questions[${i}].id must be a non-empty string` };
    }
    if (seenIds.has(id)) return { ok: false, error: `duplicate question id ${JSON.stringify(id)}` };
    seenIds.add(id);
    if (typeof prompt !== "string" || !prompt.trim()) {
      return { ok: false, error: `questions[${i}].prompt must be a non-empty string` };
    }

    const optionsRaw = item.options;
    if (!Array.isArray(optionsRaw) || optionsRaw.length < 2) {
      return { ok: false, error: `questions[${i}].options must have at least two choices` };
    }

    const options: AskUserQuestion["options"] = [];
    const seenOpt = new Set<string>();
    for (let oi = 0; oi < optionsRaw.length; oi++) {
      const opt = optionsRaw[oi];
      if (!isRecord(opt)) {
        return { ok: false, error: `questions[${i}].options[${oi}] must be an object` };
      }
      const optId = opt.id;
      const label = opt.label;
      if (typeof optId !== "string" || !optId.trim()) {
        return { ok: false, error: `questions[${i}].options[${oi}].id required` };
      }
      if (typeof label !== "string" || !label.trim()) {
        return { ok: false, error: `questions[${i}].options[${oi}].label required` };
      }
      if (seenOpt.has(optId)) {
        return { ok: false, error: `duplicate option id ${JSON.stringify(optId)} in question ${JSON.stringify(id)}` };
      }
      seenOpt.add(optId);
      options.push({ id: optId.trim(), label: label.trim() });
    }

    questions.push({
      id: id.trim(),
      prompt: prompt.trim(),
      options,
      allowMultiple: item.allow_multiple === true,
      allowOther: item.allow_other === true,
    });
  }

  return { ok: true, questions };
}

export const askUserTool: ToolDefinition = {
  name: "ask_user",
  description:
    "Ask the human operator structured clarifying questions with numbered multiple-choice options (and optional free-text via allow_other). The operator may type skip to cancel and clarify at the next You: prompt. If the tool result has skipped: true, wait for their next message; do not repeat the same ask_user options. Use this to resolve ambiguity instead of guessing or spawning shell commands.",
  parameters: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        description: "One or more questions to present in order",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "Stable id echoed in the tool result" },
            prompt: { type: "string", description: "Question text shown to the user" },
            options: {
              type: "array",
              minItems: 2,
              items: {
                type: "object",
                properties: {
                  id: { type: "string", description: "Option id echoed in the result" },
                  label: { type: "string", description: "Human-readable option label" },
                },
                required: ["id", "label"],
              },
            },
            allow_multiple: {
              type: "boolean",
              description: "When true, the user may select several numbered options (comma-separated)",
            },
            allow_other: {
              type: "boolean",
              description: "When true, the user may answer with free text using other: …",
            },
          },
          required: ["id", "prompt", "options"],
        },
      },
    },
    required: ["questions"],
  },
  async execute(args) {
    const parsed = parseAskUserQuestions(args);
    if (!parsed.ok) throw new Error(parsed.error);

    const prompt = getAskUserPrompt();
    if (!prompt) {
      throw new Error(
        "ask_user is not available in this session (use interactive REPL, or one-shot with --trust and a TTY)",
      );
    }

    try {
      const answers = await prompt({ questions: parsed.questions });
      return JSON.stringify({ answers }, null, 2);
    } catch (e) {
      if (e instanceof AskUserSkippedError) {
        return JSON.stringify(
          {
            skipped: true,
            message: e.message,
            dismissed: e.context.dismissed,
            answers: [],
          },
          null,
          2,
        );
      }
      throw e;
    }
  },
};