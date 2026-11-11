import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { runAgent } from "../agent/loop.ts";
import type { AgentRenderer } from "../ui/renderer.ts";
import type { PolicyRequest } from "../agent/policy.ts";
import { createReplPolicyPrompt } from "./policy-prompt.ts";
import type { Message, Provider, Tool } from "../types.ts";

export type ReplOptions = {
  provider: Provider;
  model: string;
  tools: Tool[];
  onEvent: AgentRenderer["onEvent"];
  renderer: AgentRenderer;
  onPolicyPrompt?: (request: PolicyRequest) => Promise<boolean>;
  trust?: boolean;
  /** Matches renderer / CLI color policy for approval prompts. */
  useColor?: boolean;
};

function replHelp(): void {
  console.log(`Commands:
  /help   Show this message
  /clear  Reset in-session conversation context
  /exit   Quit (Ctrl+D also exits)

  With --bash-policy prompt, bash runs only after you approve at the prompt (y/N).
  With --bash-policy auto and kernel sandbox active, routine bash runs without per-command approval.
`);
}

export async function runRepl(opts: ReplOptions): Promise<void> {
  const messages: Message[] = [];
  const rl = readline.createInterface({ input, output, terminal: true });
  const onPolicyPrompt =
    opts.onPolicyPrompt ??
    createReplPolicyPrompt(rl, { useColor: opts.useColor });

  console.log(
    `nanoHarness interactive (${opts.provider.name}, ${opts.model}). /help for commands, /exit or Ctrl+D to quit.\n`,
  );

  try {
    for (;;) {
      let line: string;
      try {
        line = await rl.question(opts.renderer.userQuestionPrompt());
      } catch {
        break;
      }

      const trimmed = line.trim();
      if (trimmed === "") continue;

      switch (trimmed) {
        case "/exit":
        case "/quit":
          return;
        case "/clear":
          messages.length = 0;
          console.log("Context cleared.\n");
          continue;
        case "/help":
          replHelp();
          continue;
        default:
          break;
      }

      messages.push({ role: "user", content: trimmed });
      try {
        await runAgent({
          ...opts,
          messages,
          onEvent: opts.onEvent,
          sessionMode: "repl",
          onPolicyPrompt,
          trust: opts.trust,
        });
      } catch (e) {
        console.error(
          `\nnhr: ${e instanceof Error ? e.message : String(e)}\n`,
        );
      }
      console.log("");
    }
  } finally {
    rl.close();
  }
}
