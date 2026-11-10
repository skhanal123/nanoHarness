import type { AgentEvent } from "../agent/loop.ts";
import { redactForLogs } from "../config/redact.ts";
import type { Provider } from "../types.ts";
import { createTheme, shouldUseColor, type Theme } from "./theme.ts";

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
  let assistantBodyOpen = false;

  const openAssistantBody = () => {
    if (assistantBodyOpen) return;
    assistantBodyOpen = true;
    process.stdout.write(
      `${theme.assistantLabel("Assistant:")}${theme.reset} `,
    );
  };

  const closeAssistantBody = () => {
    if (!assistantBodyOpen) return;
    assistantBodyOpen = false;
  };

  return {
    userQuestionPrompt: () => theme.userPrompt(),

    onEvent(event: AgentEvent) {
      switch (event.type) {
        case "text":
          openAssistantBody();
          process.stdout.write(event.delta);
          break;
        case "tool_start": {
          closeAssistantBody();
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
          closeAssistantBody();
          const { usage, stopReason } = event.message;
          const summary = `${opts.provider.name} · ${opts.model} · in ${usage.input} · out ${usage.output} · ${stopReason}`;
          console.log(`\n${theme.labeledLine("turn", summary)}`);
          break;
        }
        case "message":
          break;
      }
    },
  };
}
