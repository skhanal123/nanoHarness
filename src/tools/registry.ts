import type { Tool, Toolset, ToolSource } from "../types.ts";
import type { AgentMode } from "../orchestrator/roles.ts";
import { roleSpec } from "../prompt/roles.ts";
import {
  toolsForProfile,
  withoutBash,
  type ToolProfile,
} from "./profiles.ts";
import { assertExtensionTranscriptName } from "./transcript-name.ts";
import { toolKind } from "./meta.ts";
import { delegateTaskTool } from "./delegate-task.ts";
import { submitHandoffResultTool } from "./submit-handoff-result.ts";

export type BuildToolsetOptions = {
  profile: ToolProfile;
  /** Never expose bash (even when profile is `full`). */
  noBash?: boolean;
  /** When `orchestrator`, adds `delegate_task` if the active role can delegate. Workers get `submit_handoff_result`. */
  agentMode?: AgentMode;
  /** Active role card id (controls delegate_task exposure for orchestrator parents). */
  roleId?: string;
  /**
   * MCP and other adapters. Each entry must declare `source`, `qualifiedName`,
   * and use `name` equal to `qualifiedName` for provider-facing tool calls.
   */
  extensions?: Tool[];
};

function registerBuiltin(tool: Tool): Tool {
  return {
    ...tool,
    source: "builtin" satisfies ToolSource,
    qualifiedName: tool.name,
  };
}

function assertExtensionTool(tool: Tool): void {
  if (tool.source !== "mcp") {
    throw new Error(
      `nhr: extension tool "${tool.name}" must set source: "mcp"`,
    );
  }
  if (!tool.qualifiedName) {
    throw new Error(
      `nhr: extension tool "${tool.name}" must set qualifiedName`,
    );
  }
  if (tool.name !== tool.qualifiedName) {
    throw new Error(
      `nhr: extension tool name must match qualifiedName (got "${tool.name}" vs "${tool.qualifiedName}")`,
    );
  }
  assertExtensionTranscriptName(tool.qualifiedName);
}

/**
 * Composes built-in tools for the active profile plus optional extension adapters
 * into the single list passed to `runAgent`.
 */
export function buildToolset(opts: BuildToolsetOptions): Toolset {
  let builtins = toolsForProfile(opts.profile);
  if (opts.noBash) {
    builtins = withoutBash(builtins);
  }

  const extensions = opts.extensions ?? [];
  for (const ext of extensions) {
    assertExtensionTool(ext);
  }

  const agentMode = opts.agentMode ?? "single";
  const roleId = opts.roleId ?? "default";
  const orchestrationTools: Tool[] = [];
  if (agentMode === "orchestrator" && roleSpec(roleId).canDelegate) {
    orchestrationTools.push({ ...delegateTaskTool, kind: toolKind(delegateTaskTool.name) });
  }
  if (agentMode === "worker") {
    orchestrationTools.push({
      ...submitHandoffResultTool,
      kind: toolKind(submitHandoffResultTool.name),
    });
  }

  const tools: Tool[] = [
    ...builtins.map(registerBuiltin),
    ...orchestrationTools.map(registerBuiltin),
    ...extensions,
  ];
  const byQualifiedName = new Map<string, Tool>();

  for (const tool of tools) {
    const key = tool.qualifiedName ?? tool.name;
    if (byQualifiedName.has(key)) {
      throw new Error(`nhr: duplicate qualified tool name: ${key}`);
    }
    byQualifiedName.set(key, tool);
  }

  return { tools, byQualifiedName };
}
