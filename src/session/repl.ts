import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { runAgent } from "../agent/loop.ts";
import type { AgentRenderer } from "../ui/renderer.ts";
import type { PolicyRequest } from "../agent/policy.ts";
import { createReplPolicyPrompt } from "./policy-prompt.ts";
import { createReplAskUserPrompt } from "./ask-user-prompt.ts";
import { setAskUserPrompt } from "../tools/ask-user-runtime.ts";
import type { SessionStore } from "./store.ts";
import { getWorkspaceRoot } from "../tools/util.ts";
import type { Message, Provider, Tool } from "../types.ts";
import { createTheme, type Theme } from "../ui/theme.ts";
import { DEFAULT_SESSION_TITLE } from "./store.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import type { ToolProfile } from "../tools/profiles.ts";
import {
  formatSkillCatalogList,
  parseSkillSlashInput,
  resolveSkillSlashLine,
} from "../skills/invoke.ts";
import { beginUserTurnSkills, endUserTurnSkills } from "../skills/runtime.ts";

export type ReplOptions = {
  provider: Provider;
  model: string;
  tools: Tool[];
  toolsByQualifiedName?: ReadonlyMap<string, Tool>;
  /** Optional workspace guide from `GUIDE.md` (US-H8), applied each turn. */
  system?: string;
  onEvent: AgentRenderer["onEvent"];
  renderer: AgentRenderer;
  onPolicyPrompt?: (request: PolicyRequest) => Promise<boolean>;
  trust?: boolean;
  /** Matches renderer / CLI color policy for approval prompts. */
  useColor?: boolean;
  sessionStore?: SessionStore;
  /** Initial transcript and active session id when persistence is enabled. */
  session?: { sessionId: string; messages: Message[] };
  /** Tear down MCP stdio children when the REPL loop ends (US-I11). */
  onShutdown?: () => void | Promise<void>;
  /** Merged skill catalog for `/skills` and `/<name>` (US-K2). */
  skillCatalog?: SkillCatalog;
  toolProfile?: ToolProfile;
  skillsEnabled?: boolean;
};

function shortSessionId(id: string): string {
  return id.slice(0, 8);
}

/** Dim session context line (US-H14): title plus short id, once per context change. */
function printActiveSessionChrome(
  store: SessionStore,
  sessionId: string,
  theme: Theme,
  titleOverride?: string,
): void {
  const title =
    titleOverride ??
    store.getTitle(sessionId) ??
    DEFAULT_SESSION_TITLE;
  const value = `${title} (${shortSessionId(sessionId)})`;
  console.log(`${theme.labeledLine("Session", value)}\n`);
}

function printSessionList(store: SessionStore, workspaceRoot: string): void {
  const rows = store.listSessions(workspaceRoot);
  if (rows.length === 0) {
    console.log("No saved conversations for this workspace.\n");
    return;
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    console.log(
      `  ${i + 1}. ${row.title}  (${shortSessionId(row.id)})  ${row.updatedAt}`,
    );
  }
  console.log("");
}

function replHelp(sessionStore?: SessionStore): void {
  const sessionLines = sessionStore?.enabled
    ? `
  /sessions       List saved conversations (title, id, last updated)
  /resume <n|id>  Switch to a saved conversation by list number or id
  /new            Start a new saved conversation (keeps up to 5 per workspace)
  /title <text>   Rename the current saved conversation (shown in /sessions)
`
    : "";
  console.log(`Commands:
  /help   Show this message
  /skills List workflow skills (invoke with /<name> [args])
  /clear  Reset in-session conversation context (saved transcript unchanged on disk)
  /exit   Quit (Ctrl+D also exits)${sessionLines}
  With --bash-policy prompt, bash runs only after you approve at the prompt (y/N).
  With --bash-policy auto and kernel sandbox active, routine bash runs without per-command approval.
  Mutating or open-network MCP tools always ask for approval in the REPL (y/N), like bash under --bash-policy prompt.
  ask_user shows numbered multiple-choice questions (and optional free text) when the model needs clarification.
  During ask_user, type skip or cancel to dismiss the questionnaire and send a clearer message at You:.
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

  setAskUserPrompt(createReplAskUserPrompt(rl, { useColor: opts.useColor }));

  const theme = createTheme(Boolean(opts.useColor));
  console.log(
    `nanoHarness interactive (${opts.provider.name}, ${opts.model}). /help for commands, /exit or Ctrl+D to quit.\n`,
  );
  if (store?.enabled && sessionId && messages.length > 0) {
    printActiveSessionChrome(store, sessionId, theme);
  }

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
        case "/skills":
          if (opts.skillsEnabled === false) {
            console.log("Skill catalog is disabled (--no-skills).\n");
            continue;
          }
          console.log(formatSkillCatalogList(opts.skillCatalog ?? { entries: new Map(), warnings: [] }));
          continue;
        case "/new":
          if (!store?.enabled) {
            console.log("Session store is disabled.\n");
            continue;
          }
          {
            const fresh = store.startNewSession(getWorkspaceRoot());
            sessionId = fresh.sessionId;
            messages.length = 0;
            replaceOnNextPersist = false;
            titled = false;
          }
          continue;
        case "/sessions":
          if (!store?.enabled) {
            console.log("Session store is disabled.\n");
            continue;
          }
          printSessionList(store, getWorkspaceRoot());
          continue;
        default:
          if (trimmed.startsWith("/title")) {
            if (!store?.enabled) {
              console.log("Session store is disabled.\n");
              continue;
            }
            if (!sessionId) {
              console.log(
                "No saved conversation yet — send a message first.\n",
              );
              continue;
            }
            const text = trimmed.slice("/title".length).trim();
            if (!text) {
              console.log("Usage: /title <text>\n");
              continue;
            }
            store.setTitle(sessionId, text);
            titled = true;
            printActiveSessionChrome(store, sessionId, theme, text.slice(0, 72));
            continue;
          }
          if (trimmed.startsWith("/resume")) {
            if (!store?.enabled) {
              console.log("Session store is disabled.\n");
              continue;
            }
            const target = trimmed.slice("/resume".length).trim();
            if (!target) {
              console.log("Usage: /resume <list number|session id>\n");
              continue;
            }
            const resumed = store.resumeSession(getWorkspaceRoot(), target);
            if (!resumed) {
              console.log(`No saved session matches "${target}".\n`);
              continue;
            }
            sessionId = resumed.sessionId;
            messages.length = 0;
            messages.push(...resumed.messages);
            replaceOnNextPersist = false;
            titled = messages.some((m) => m.role === "user");
            printActiveSessionChrome(store, sessionId, theme);
            continue;
          }
          break;
      }

      let userContent = trimmed;
      let sessionTitleLine = trimmed;
      let invokedSkillName: string | undefined;
      if (trimmed.startsWith("/") && opts.skillsEnabled === false && parseSkillSlashInput(trimmed)) {
        console.log("Skill catalog is disabled (--no-skills).\n");
        continue;
      }
      if (trimmed.startsWith("/") && opts.skillsEnabled !== false && opts.skillCatalog) {
        const skillResolved = resolveSkillSlashLine(
          trimmed,
          opts.skillCatalog,
          opts.toolProfile ?? "workspace",
          true,
        );
        if (skillResolved) {
          if (!skillResolved.ok) {
            console.log(`${skillResolved.error}\n`);
            continue;
          }
          userContent = skillResolved.userMessage;
          invokedSkillName = skillResolved.skillName;
        }
      }

      if (store?.enabled && !sessionId) {
        sessionId = store.beginSession(getWorkspaceRoot(), sessionTitleLine);
        titled = true;
        printActiveSessionChrome(store, sessionId, theme);
      } else if (store?.enabled && sessionId && !titled) {
        store.maybeAutoTitle(sessionId, sessionTitleLine);
        titled = true;
      }

      messages.push({ role: "user", content: userContent });
      const lenBeforeTurn = messages.length;
      beginUserTurnSkills(invokedSkillName);
      try {
        await runAgent({
          ...opts,
          system: opts.system,
          messages,
          onEvent: opts.onEvent,
          sessionMode: "repl",
          onPolicyPrompt,
          trust: opts.trust,
          toolsByQualifiedName: opts.toolsByQualifiedName,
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
      } finally {
        endUserTurnSkills();
      }
      console.log("");
    }
  } finally {
    setAskUserPrompt(undefined);
    rl.close();
    await opts.onShutdown?.();
    store?.close();
  }
}
