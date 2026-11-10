import type * as readline from "node:readline/promises";
import type { PolicyRequest } from "../agent/policy.ts";
import { redactForLogs } from "../config/redact.ts";
import { createTheme, shouldUseColor } from "../ui/theme.ts";

/** Key args shown before the user approves a prompted tool (US-G07). */
export function policyPromptDetail(request: PolicyRequest): string {
  const { toolName, arguments: args } = request;
  if (toolName === "bash") {
    const command = args.command;
    if (typeof command === "string") return redactForLogs(command);
  }
  return redactForLogs(JSON.stringify(args));
}

/** Interactive y/n gate for policy `prompt` decisions in the REPL. */
export function createReplPolicyPrompt(
  rl: readline.Interface,
  options?: { useColor?: boolean },
): (request: PolicyRequest) => Promise<boolean> {
  const theme = createTheme(options?.useColor ?? shouldUseColor());
  return async (request) => {
    const detail = policyPromptDetail(request);
    console.log(
      `\n${theme.labeledLine("approval", `${request.toolName} — ${detail}`)}`,
    );
    const raw = await rl.question(`${theme.dim("Run this tool? [y/N]:")} `);
    const answer = raw.trim().toLowerCase();
    return answer === "y" || answer === "yes" || answer === "ok" || answer === "okay" || answer === 'sure' || answer === 'go';
  };
}
