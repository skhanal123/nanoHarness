import type * as readline from "node:readline/promises";
import {
  AskUserSkippedError,
  type AskUserAnswer,
  type AskUserQuestion,
} from "../tools/ask-user-runtime.ts";
import { createTheme, shouldUseColor, type Theme } from "../ui/theme.ts";

function displayIndex(n: number): string {
  return String(n);
}

const SKIP_LINE = /^(?:skip|cancel|\/skip|\/cancel)$/i;

/** Whole-line skip tokens — abort the entire ask_user call (exported for smoke tests). */
export function isAskUserSkipLine(raw: string): boolean {
  return SKIP_LINE.test(raw.trim());
}

/** Terminal recap after skip (harness-owned; exported for smoke tests). */
export function formatAskUserSkipRecap(question: AskUserQuestion): string {
  const labels = question.options.map((o) => o.label).join(", ");
  const suffix = question.allowOther
    ? " (or describe something else at You:)"
    : " (or say more at You:)";
  return `Want to clarify at You:? Last question was ${JSON.stringify(question.prompt)} — options were ${labels}${suffix}`;
}

function parseChoiceLine(
  raw: string,
  maxIndex: number,
  allowMultiple: boolean,
  hasOther: boolean,
): { indices: number[]; otherText?: string } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: "empty response" };

  if (hasOther && /^other\b/i.test(trimmed)) {
    const rest = trimmed.replace(/^other\s*:?\s*/i, "").trim();
    if (!rest) return { error: "type a free-text answer after Other" };
    return { indices: [], otherText: rest };
  }

  const parts = allowMultiple
    ? trimmed.split(/[,\s]+/).filter(Boolean)
    : [trimmed];

  const indices: number[] = [];
  for (const part of parts) {
    const asNum = Number(part);
    if (!Number.isInteger(asNum) || asNum < 1 || asNum > maxIndex) {
      return { error: `invalid choice "${part}" (use 1–${maxIndex})` };
    }
    if (!indices.includes(asNum - 1)) indices.push(asNum - 1);
  }

  if (indices.length === 0) return { error: "no valid choice" };
  if (!allowMultiple && indices.length > 1) {
    return { error: "pick only one option (or enable allow_multiple)" };
  }

  return { indices };
}

/** Present structured questions and collect answers via a line-oriented prompt. */
export async function collectAskUserAnswers(
  questions: AskUserQuestion[],
  askLine: (promptLine: string) => Promise<string>,
  theme?: Theme,
): Promise<AskUserAnswer[]> {
  const t = theme ?? createTheme(shouldUseColor());
  const answers: AskUserAnswer[] = [];

  for (let qi = 0; qi < questions.length; qi++) {
    const q = questions[qi]!;
    console.log(`\n${t.labeledLine(`Question ${qi + 1}`, q.prompt)}`);
    const maxChoice = q.options.length;
    for (let oi = 0; oi < q.options.length; oi++) {
      const opt = q.options[oi]!;
      console.log(`  ${displayIndex(oi + 1)}) ${opt.label} (${opt.id})`);
    }
    if (q.allowOther) {
      console.log(`  Other — reply with "other: your answer"`);
    }
    console.log(t.dim('  Type "skip" to cancel and answer at the next You: prompt'));

    const hint = q.allowMultiple
      ? `Choices (comma-separated) [1–${maxChoice}${q.allowOther ? ", other: …, or skip" : ", or skip"}]:`
      : `Choice [1–${maxChoice}${q.allowOther ? ", other: …, or skip" : ", or skip"}]:`;

    for (;;) {
      const raw = await askLine(`${t.dim(hint)} `);
      if (isAskUserSkipLine(raw)) {
        console.log("");
        console.log(t.dim(`  ${formatAskUserSkipRecap(q)}`));
        console.log("");
        throw new AskUserSkippedError(questions, qi);
      }
      const parsed = parseChoiceLine(raw, maxChoice, Boolean(q.allowMultiple), Boolean(q.allowOther));
      if ("error" in parsed) {
        console.log(t.dim(`  ${parsed.error}; try again.`));
        continue;
      }

      if (parsed.otherText !== undefined) {
        answers.push({ id: q.id, selected: ["other"], other: parsed.otherText });
        break;
      }

      const selected = parsed.indices.map((i) => q.options[i]!.id);
      answers.push({ id: q.id, selected });
      break;
    }
  }

  console.log("");
  return answers;
}

/** REPL handler wired from {@link runRepl}. */
export function createReplAskUserPrompt(
  rl: readline.Interface,
  options?: { useColor?: boolean },
): (payload: { questions: AskUserQuestion[] }) => Promise<AskUserAnswer[]> {
  const theme = createTheme(options?.useColor ?? shouldUseColor());
  return (payload) =>
    collectAskUserAnswers(payload.questions, (line) => rl.question(line), theme);
}