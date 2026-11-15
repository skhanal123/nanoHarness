import { join } from "node:path";

/** Project-local nanoHarness configuration root (skills, commands, MCP, etc.). */
export const NANO_PROJECT_DIR = ".nano";

/** Canonical team MCP config (US-I2); same `mcpServers` JSON as Cursor/Claude. */
export const PROJECT_MCP_REL = join(NANO_PROJECT_DIR, "mcp", "mcp.json");

/** Root fallback for pasted Cursor/Claude configs. */
export const LEGACY_ROOT_MCP_FILENAME = ".mcp.json";

/** Shown in `--help` and docs. */
export function projectMcpConfigHint(): string {
  return PROJECT_MCP_REL.replace(/\\/g, "/");
}

export function projectMcpPaths(workspaceRoot: string): {
  canonical: string;
  legacy: string;
} {
  return {
    canonical: join(workspaceRoot, PROJECT_MCP_REL),
    legacy: join(workspaceRoot, LEGACY_ROOT_MCP_FILENAME),
  };
}