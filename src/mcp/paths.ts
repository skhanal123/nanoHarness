import { join } from "node:path";
import { userStateDir } from "../config/state-path.ts";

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

/** Optional user MCP config (US-I3); same directory family as session DB / state. */
export function userMcpConfigPath(): string {
  const override = process.env.NHR_USER_MCP_CONFIG;
  if (override) return override;
  return join(userStateDir(), "mcp.json");
}

export function userMcpConfigPathHint(): string {
  return process.platform === "win32"
    ? "%USERPROFILE%\\.nanoharness\\mcp.json"
    : "~/.config/nanoharness/mcp.json";
}