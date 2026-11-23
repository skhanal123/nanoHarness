import type { PolicyDecision, PolicyRequest } from "../agent/policy.ts";
import { isMcpQualifiedToolName } from "./qualified.ts";

function isMcpRequest(request: PolicyRequest): boolean {
  if (request.source === "mcp") return true;
  if (request.source === "builtin") return false;
  return isMcpQualifiedToolName(request.toolName);
}

/**
 * Default MCP extension policy (US-I8 / US-I9): mutating and open-network tools prompt in REPL;
 * read/search kinds allow. One-shot resolution is handled in {@link resolvePolicyDecision}.
 */
export function evaluateMcpToolPolicy(
  request: PolicyRequest,
): PolicyDecision | undefined {
  if (!isMcpRequest(request)) return undefined;

  if (request.mcpOpenWorld) {
    return {
      action: "prompt",
      reason: "MCP tool may use open network access; approval required",
    };
  }

  if (request.kind === "write" || request.kind === "shell") {
    return {
      action: "prompt",
      reason: "mutating MCP tools require explicit approval",
    };
  }

  if (request.kind === "read" || request.kind === "search" || request.kind === "interactive") {
    return { action: "allow" };
  }

  return {
    action: "prompt",
    reason: "MCP tool requires explicit approval",
  };
}