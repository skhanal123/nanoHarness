export const MCP_QUALIFIED_PREFIX = "mcp__";

/** Model- and registry-facing name: `mcp__<server>__<tool>`. */
export function mcpQualifiedName(serverName: string, toolName: string): string {
  return `${MCP_QUALIFIED_PREFIX}${serverName}__${toolName}`;
}

/** True when `name` matches the MCP extension namespace (US-I5). */
export function isMcpQualifiedToolName(name: string): boolean {
  if (!name.startsWith(MCP_QUALIFIED_PREFIX)) return false;
  return name.indexOf("__", MCP_QUALIFIED_PREFIX.length) !== -1;
}
