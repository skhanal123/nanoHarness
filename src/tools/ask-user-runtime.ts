/** Session hook for the built-in `ask_user` tool (REPL blocks until answered; US-L5). */

export type AskUserOption = {
  id: string;
  label: string;
};

export type AskUserQuestion = {
  id: string;
  prompt: string;
  options: AskUserOption[];
  allowMultiple?: boolean;
  allowOther?: boolean;
};

export type AskUserAnswer = {
  id: string;
  selected: string[];
  other?: string;
};

export type AskUserPayload = {
  questions: AskUserQuestion[];
};

export type AskUserPromptFn = (payload: AskUserPayload) => Promise<AskUserAnswer[]>;

let promptFn: AskUserPromptFn | undefined;

export function setAskUserPrompt(fn: AskUserPromptFn | undefined): void {
  promptFn = fn;
}

export function getAskUserPrompt(): AskUserPromptFn | undefined {
  return promptFn;
}

/** Question metadata returned when the operator skips (unanswered tail of the questionnaire). */
export type AskUserDismissedQuestion = Pick<
  AskUserQuestion,
  "id" | "prompt" | "options" | "allowMultiple" | "allowOther"
>;

export type AskUserSkippedContext = {
  /** Index in the original questions array where skip occurred. */
  atIndex: number;
  /** Unanswered questions including the one active when skip was typed. */
  dismissed: AskUserDismissedQuestion[];
};

function toDismissed(q: AskUserQuestion): AskUserDismissedQuestion {
  return {
    id: q.id,
    prompt: q.prompt,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
    allowMultiple: q.allowMultiple,
    allowOther: q.allowOther,
  };
}

/** Thrown when the operator cancels an in-progress ask_user questionnaire (REPL returns to You:). */
export class AskUserSkippedError extends Error {
  readonly skipped = true as const;
  readonly context: AskUserSkippedContext;

  constructor(questions: AskUserQuestion[], atIndex: number) {
    const dismissed = questions.slice(atIndex).map(toDismissed);
    const active = dismissed[0];
    const promptHint = active ? ` at ${JSON.stringify(active.prompt)}` : "";
    super(
      `User skipped clarifying questions${promptHint}. ` +
        "Do not call ask_user again with the same options; wait for their next message " +
        "or give a one-sentence recap of dismissed options.",
    );
    this.name = "AskUserSkippedError";
    this.context = { atIndex, dismissed };
  }
}