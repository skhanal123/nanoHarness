import { isMcpQualifiedToolName } from "../mcp/qualified.ts";

export type ToolTranscriptNameInput = {
  name: string;
  qualifiedName?: string;
};

/**
 * Tool name as seen by the model, persisted transcript, and terminal tool lines (US-I5).
 * Built-ins keep short names; MCP extensions always use `mcp__<server>__<tool>`.
 */
export function toolTranscriptName(tool: ToolTranscriptNameInput): string {
  return tool.qualifiedName ?? tool.name;
}

export function assertExtensionTranscriptName(name: string): void {
  if (!isMcpQualifiedToolName(name)) {
    throw new Error(
      `nhr: MCP tool must use a qualified transcript name (mcp__<server>__<tool>), got "${name}"`,
    );
  }
}