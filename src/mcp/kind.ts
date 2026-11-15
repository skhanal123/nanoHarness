import type { ToolKind } from "../tools/meta.ts";

type McpAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  openWorldHint?: boolean;
};

/**
 * Map MCP tool metadata to harness `ToolKind` (annotations are hints only; default conservative).
 */
export function mcpToolKind(
  name: string,
  description: string | undefined,
  annotations: McpAnnotations | undefined,
): ToolKind {
  if (annotations?.readOnlyHint === true) return "read";
  if (annotations?.destructiveHint === true) return "write";
  const lower = `${name} ${description ?? ""}`.toLowerCase();
  if (/\b(search|find|grep|query|lookup)\b/.test(lower)) return "search";
  if (annotations?.openWorldHint === true) return "write";
  return "write";
}
