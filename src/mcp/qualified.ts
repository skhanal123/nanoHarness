/** Model- and registry-facing name: `mcp__<server>__<tool>`. */
export function mcpQualifiedName(serverName: string, toolName: string): string {
  return `mcp__${serverName}__${toolName}`;
}
