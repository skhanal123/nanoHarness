import { evaluateShellPolicy } from "./bash-policy.ts";
import { evaluateMcpToolPolicy } from "../mcp/policy.ts";
import type { ToolKind } from "../tools/meta.ts";
import type { ToolSource } from "../types.ts";

/** Outcome of a policy evaluator before any user prompt (--trust is applied in resolvePolicy). */
export type PolicyDecision =
  | { action: "allow" }
  | { action: "deny"; reason: string }
  | { action: "prompt"; reason?: string };

export type PolicyRequest = {
  toolName: string;
  kind: ToolKind;
  arguments: Record<string, unknown>;
  sessionMode: "repl" | "one-shot";
  trust: boolean;
  source?: ToolSource;
  qualifiedName?: string;
  /** From MCP `openWorldHint` when the tool may reach external networks. */
  mcpOpenWorld?: boolean;
};

/** Pluggable hook — P1-full can replace this with rules-file evaluation. */
export type PolicyEvaluator = (request: PolicyRequest) => PolicyDecision;

function evaluateDelegationPolicy(request: PolicyRequest): PolicyDecision | undefined {
  if (request.toolName === "delegate_task") {
    if (request.sessionMode === "one-shot") {
      return {
        action: "deny",
        reason: "delegate_task requires interactive REPL orchestrator mode",
      };
    }
    return { action: "allow" };
  }
  if (request.toolName === "submit_handoff_result") {
    return { action: "allow" };
  }
  return undefined;
}

function evaluateAskUserPolicy(request: PolicyRequest): PolicyDecision | undefined {
  if (request.toolName !== "ask_user") return undefined;
  if (request.sessionMode === "one-shot" && !request.trust) {
    return {
      action: "deny",
      reason: "ask_user requires an interactive REPL (or pass --trust for one-shot with a TTY)",
    };
  }
  return { action: "allow" };
}

export const defaultPolicyEvaluator: PolicyEvaluator = (request) => {
  const delegation = evaluateDelegationPolicy(request);
  if (delegation) return delegation;
  const askUser = evaluateAskUserPolicy(request);
  if (askUser) return askUser;
  if (request.kind === "shell") {
    const command =
      typeof request.arguments.command === "string"
        ? request.arguments.command
        : String(request.arguments.command ?? "");
    return evaluateShellPolicy(command);
  }
  const mcpDecision = evaluateMcpToolPolicy(request);
  if (mcpDecision) return mcpDecision;
  return { action: "allow" };
};

export type PolicyResolveHooks = {
  trust: boolean;
  onPrompt?: (request: PolicyRequest) => Promise<boolean>;
};

export type PolicyResolveResult =
  | { resolved: "execute" }
  | { resolved: "skip"; outcome: "denied" | "skipped"; message: string };

/** Turn allow | deny | prompt into execute vs skip (REPL prompt, one-shot fail-closed). */
export async function resolvePolicyDecision(
  decision: PolicyDecision,
  request: PolicyRequest,
  hooks: PolicyResolveHooks,
): Promise<PolicyResolveResult> {
  switch (decision.action) {
    case "allow":
      return { resolved: "execute" };
    case "deny":
      return { resolved: "skip", outcome: "denied", message: decision.reason };
    case "prompt":
      if (hooks.trust) return { resolved: "execute" };
      if (request.sessionMode === "one-shot") {
        return {
          resolved: "skip",
          outcome: "denied",
          message:
            decision.reason ??
            `Tool "${request.toolName}" requires approval in one-shot mode (pass --trust to allow prompted tools)`,
        };
      }
      if (hooks.onPrompt) {
        const approved = await hooks.onPrompt(request);
        if (approved) return { resolved: "execute" };
        return {
          resolved: "skip",
          outcome: "skipped",
          message: `User rejected ${request.toolName}`,
        };
      }
      return {
        resolved: "skip",
        outcome: "denied",
        message:
          decision.reason ??
          `Tool "${request.toolName}" requires approval (no prompt handler configured)`,
      };
  }
}
