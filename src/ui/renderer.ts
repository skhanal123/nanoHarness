import type { AgentEvent } from "../agent/loop.ts";
import { redactForLogs } from "../config/redact.ts";
import type { AssistantMessage, Provider } from "../types.ts";
import { createTheme, shouldUseColor, type Theme } from "./theme.ts";

function finalAssistantText(message: AssistantMessage): string {
  return message.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
}

const MAX_RESULT_LINES = 20;

function printDimResult(theme: Theme, text: string): void {
  const redacted = redactForLogs(text);
  const lines = redacted.split("\n");
  const shown = lines.slice(0, MAX_RESULT_LINES);
  if (shown.length === 0) {
    console.log(theme.labeledLine("result", ""));
    return;
  }
  console.log(theme.labeledLine("result", shown[0]));
  for (const line of shown.slice(1)) {
    console.log(theme.dim(`  ${line}`));
  }
  if (lines.length > MAX_RESULT_LINES) {
    console.log(
      theme.dim(`  … ${lines.length - MAX_RESULT_LINES} more line(s)`),
    );
  }
}

export type RenderMode = "repl" | "one-shot";

export type RendererOptions = {
  provider: Provider;
  model: string;
  mode: RenderMode;
  /** When set, overrides env/TTY color detection. */
  useColor?: boolean;
};

export type AgentRenderer = {
  onEvent: (event: AgentEvent) => void;
  /** REPL readline prompt (colored "You:"). */
  userQuestionPrompt: () => string;
};

export function createAgentRenderer(opts: RendererOptions): AgentRenderer {
  const theme = createTheme(opts.useColor ?? shouldUseColor());
  let assistantHeaderOpen = false;
  let streamedReplyThisTurn = false;
  let turnVisibleText = "";

  const resetRunAssistant = () => {
    assistantHeaderOpen = false;
    streamedReplyThisTurn = false;
    turnVisibleText = "";
  };

  const resetTurnAssistant = () => {
    streamedReplyThisTurn = false;
    turnVisibleText = "";
  };

  return {
    userQuestionPrompt: () => theme.userPrompt(),

    onEvent(event: AgentEvent) {
      switch (event.type) {
        case "run_start":
          resetRunAssistant();
          break;
        case "turn_start":
          resetTurnAssistant();
          break;
        case "text":
          if (!assistantHeaderOpen) {
            process.stdout.write(
              `${theme.assistantLabel("Assistant:")}${theme.reset} `,
            );
            assistantHeaderOpen = true;
          }
          process.stdout.write(event.delta);
          turnVisibleText += event.delta;
          streamedReplyThisTurn = true;
          break;
        case "tool_start": {
          const args = redactForLogs(JSON.stringify(event.call.arguments));
          console.log(`\n${theme.labeledLine("tool-call", event.call.name)}`);
          console.log(theme.labeledLine("args", args));
          break;
        }
        case "tool_policy": {
          console.log(
            theme.dim(
              `policy ${event.outcome}: ${event.call.name} — ${event.message}`,
            ),
          );
          break;
        }
        case "tool_end": {
          console.log(theme.labeledLine("tool-result", event.call.name));
          printDimResult(theme, event.result);
          break;
        }
        case "turn_end": {
          const { usage, stopReason } = event.message;
          if (stopReason !== "toolUse") {
            if (!streamedReplyThisTurn) {
              const reply = finalAssistantText(event.message);
              if (reply) {
                console.log(
                  `${theme.assistantLabel("Assistant:")}${theme.reset} ${reply}`,
                );
              }
            } else if (turnVisibleText && !turnVisibleText.endsWith("\n")) {
              process.stdout.write("\n");
            }
          }
          const summary = `${opts.provider.name} · ${opts.model} · in ${usage.input} · out ${usage.output} · ${stopReason}`;
          console.log(`\n${theme.labeledLine("turn", summary)}`);
          resetTurnAssistant();
          break;
        }
        case "message":
          break;
      }
    },
  };
}
