import type { Tool } from "../types.ts";
import type { ToolProfile } from "../tools/profiles.ts";
import { resolveMcpConfig } from "./config.ts";
import {
  LEGACY_ROOT_MCP_FILENAME,
  projectMcpConfigHint,
} from "./paths.ts";
import {
  startMcpHost,
  type McpHostSession,
  type McpServerWireInfo,
} from "./host.ts";

export type McpSession = {
  extensions: Tool[];
  /** Negotiated MCP protocol revision per connected server (when startup succeeded). */
  servers: McpServerWireInfo[];
  shutdown: () => Promise<void>;
};

const noopSession: McpSession = {
  extensions: [],
  servers: [],
  shutdown: async () => {},
};

/**
 * Load user + workspace MCP config (US-I2, US-I3) and start stdio servers.
 */
export async function openMcpSession(opts: {
  workspaceRoot: string;
  profile: ToolProfile;
  noMcp: boolean;
}): Promise<McpSession> {
  if (opts.noMcp) return noopSession;

  const resolved = resolveMcpConfig(opts.workspaceRoot);
  if (!resolved || Object.keys(resolved.config.mcpServers).length === 0) {
    return noopSession;
  }

  if (resolved.project?.source === "legacy-root") {
    console.error(
      `nhr: using legacy workspace ${LEGACY_ROOT_MCP_FILENAME}; prefer ${projectMcpConfigHint()}.`,
    );
  }

  let host: McpHostSession;
  try {
    host = await startMcpHost({
      config: resolved.config,
      workspaceRoot: opts.workspaceRoot,
      profile: opts.profile,
    });
  } catch (e) {
    throw new Error(
      `MCP startup failed: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  return {
    extensions: host.tools,
    servers: host.servers,
    shutdown: host.shutdown,
  };
}
