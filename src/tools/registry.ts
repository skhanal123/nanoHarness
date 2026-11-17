import type { Tool, Toolset, ToolSource } from "../types.ts";
import {
  toolsForProfile,
  withoutBash,
  type ToolProfile,
} from "./profiles.ts";
import { assertExtensionTranscriptName } from "./transcript-name.ts";

export type BuildToolsetOptions = {
  profile: ToolProfile;
  /** Never expose bash (even when profile is `full`). */
  noBash?: boolean;
  /**
   * MCP and other adapters (Phase I2). Each entry must declare `source`, `qualifiedName`,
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

  const tools: Tool[] = [...builtins.map(registerBuiltin), ...extensions];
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
