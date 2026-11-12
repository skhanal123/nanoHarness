import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { runAgent } from "../agent/loop.ts";
import type { AgentRenderer } from "../ui/renderer.ts";
import type { PolicyRequest } from "../agent/policy.ts";
import { createReplPolicyPrompt } from "./policy-prompt.ts";
import type { SessionStore } from "./store.ts";
import { getWorkspaceRoot } from "../tools/util.ts";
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
  sessionStore?: SessionStore;
  /** Initial transcript and active session id when persistence is enabled. */
  session?: { sessionId: string; messages: Message[] };
};

function replHelp(sessionStore?: SessionStore): void {
  const sessionLines = sessionStore?.enabled
    ? `
  /new    Start a new saved conversation (keeps up to 5 per workspace)
`
    : "";
  console.log(`Commands:
  /help   Show this message
  /clear  Reset in-session conversation context (saved transcript unchanged on disk)
  /exit   Quit (Ctrl+D also exits)${sessionLines}
  With --bash-policy prompt, bash runs only after you approve at the prompt (y/N).
  With --bash-policy auto and kernel sandbox active, routine bash runs without per-command approval.
`);
}

export async function runRepl(opts: ReplOptions): Promise<void> {
  const store = opts.sessionStore;
  let sessionId = opts.session?.sessionId ?? "";
  const messages: Message[] = opts.session?.messages
    ? [...opts.session.messages]
    : [];
  /** After /clear, next save replaces DB rows instead of appending (US-H10). */
  let replaceOnNextPersist = false;
  let titled = messages.some((m) => m.role === "user");

  const rl = readline.createInterface({ input, output, terminal: true });
  const onPolicyPrompt =
    opts.onPolicyPrompt ??
    createReplPolicyPrompt(rl, { useColor: opts.useColor });

  const persistNote =
    store?.enabled && messages.length > 0
      ? " Resuming saved conversation.\n"
      : "";
  console.log(
    `nanoHarness interactive (${opts.provider.name}, ${opts.model}).${persistNote} /help for commands, /exit or Ctrl+D to quit.\n`,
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
          replaceOnNextPersist = Boolean(store?.enabled && sessionId);
          console.log("Context cleared.\n");
          continue;
        case "/help":
          replHelp(store);
          continue;
        case "/new":
          if (!store?.enabled || !sessionId) {
            console.log("Session store is disabled; /new has no effect. You might consider to enable it\n");
            continue;
          }
          {
            const fresh = store.startNewSession(getWorkspaceRoot());
            sessionId = fresh.sessionId;
            messages.length = 0;
            messages.push(...fresh.messages);
            replaceOnNextPersist = false;
            titled = false;
            console.log("New conversation started.\n");
          }
          continue;
        default:
          break;
      }

      if (store?.enabled && sessionId && !titled) {
        store.maybeAutoTitle(sessionId, trimmed);
        titled = true;
      }

      messages.push({ role: "user", content: trimmed });
      const lenBeforeTurn = messages.length;
      try {
        await runAgent({
          ...opts,
          messages,
          onEvent: opts.onEvent,
          sessionMode: "repl",
          onPolicyPrompt,
          trust: opts.trust,
        });
        if (store?.enabled && sessionId) {
          const delta = messages.slice(lenBeforeTurn);
          if (replaceOnNextPersist) {
            store.replaceMessages(sessionId, messages);
            replaceOnNextPersist = false;
          } else if (delta.length > 0) {
            store.appendMessages(sessionId, delta);
          }
        }
      } catch (e) {
        while (messages.length > lenBeforeTurn) messages.pop();
        console.error(
          `\nnhr: ${e instanceof Error ? e.message : String(e)}\n`,
        );
      }
      console.log("");
    }
  } finally {
    rl.close();
    store?.close();
  }
}
