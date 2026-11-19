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
import { attachMcpExitHooks } from "./lifecycle.ts";

export type McpSession = {
  extensions: Tool[];
  /** Negotiated MCP protocol revision per connected server (when startup succeeded). */
  servers: McpServerWireInfo[];
  /** Stdio MCP child PIDs while the session is open (US-I11 smoke / diagnostics). */
  childPids: number[];
  shutdown: () => Promise<void>;
};

const noopSession: McpSession = {
  extensions: [],
  servers: [],
  childPids: [],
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

  let tornDown = false;
  let detachExitHooks = () => {};
  const shutdown = async () => {
    if (tornDown) return;
    tornDown = true;
    detachExitHooks();
    await host.shutdown();
  };
  if (host.childPids.length > 0) {
    detachExitHooks = attachMcpExitHooks(shutdown);
  }

  return {
    extensions: host.tools,
    servers: host.servers,
    childPids: host.childPids,
    shutdown,
  };
}
