import type { CallToolResult } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { Client } from "@modelcontextprotocol/client";
import { createMcpClient } from "./client.ts";
import type { Tool } from "../types.ts";
import type { ToolKind } from "../tools/meta.ts";
import type { ToolProfile } from "../tools/profiles.ts";
import type { McpConfigFile, McpServerEntry } from "./config.ts";
import { mcpToolKind } from "./kind.ts";
import { mcpQualifiedName } from "./qualified.ts";

const MCP_REQUEST_TIMEOUT_MS = 60_000;

type ManagedServer = {
  name: string;
  client: Client;
  transport: StdioClientTransport;
  protocolVersion?: string;
  protocolEra?: ReturnType<Client["getProtocolEra"]>;
};

export type McpServerWireInfo = {
  name: string;
  protocolVersion?: string;
  protocolEra?: "modern" | "legacy";
};

function formatCallToolResult(result: CallToolResult): string {
  const parts: string[] = [];
  for (const block of result.content ?? []) {
    if (block.type === "text") parts.push(block.text);
    else if (block.type === "image") parts.push("[image content]");
    else if (block.type === "resource") parts.push("[resource content]");
    else parts.push(`[${(block as { type: string }).type} content]`);
  }
  const body = parts.join("\n") || "(empty result)";
  return result.isError ? `Error: ${body}` : body;
}

function allowsToolForProfile(kind: ToolKind, profile: ToolProfile): boolean {
  if (profile === "read-only") {
    return kind === "read" || kind === "search" || kind === "interactive";
  }
  return true;
}

function serverSpawnParams(
  entry: McpServerEntry,
  workspaceRoot: string,
): ConstructorParameters<typeof StdioClientTransport>[0] {
  return {
    command: entry.command,
    args: entry.args,
    env: entry.env,
    cwd: entry.cwd ?? workspaceRoot,
    stderr: "ignore",
  };
}

async function connectServer(
  serverName: string,
  entry: McpServerEntry,
  workspaceRoot: string,
): Promise<ManagedServer> {
  const transport = new StdioClientTransport(serverSpawnParams(entry, workspaceRoot));
  const client = createMcpClient();
  await client.connect(transport);
  return {
    name: serverName,
    client,
    transport,
    protocolVersion: client.getNegotiatedProtocolVersion(),
    protocolEra: client.getProtocolEra(),
  };
}

async function toolsFromServer(
  managed: ManagedServer,
  profile: ToolProfile,
): Promise<Tool[]> {
  const { tools } = await managed.client.listTools(undefined, {
    timeout: MCP_REQUEST_TIMEOUT_MS,
  });
  const adapters: Tool[] = [];
  for (const spec of tools) {
    const kind = mcpToolKind(spec.name, spec.description, spec.annotations);
    if (!allowsToolForProfile(kind, profile)) continue;

    const qualifiedName = mcpQualifiedName(managed.name, spec.name);
    const inputSchema = spec.inputSchema;
    const parameters =
      inputSchema && typeof inputSchema === "object" && !Array.isArray(inputSchema)
        ? (inputSchema as Record<string, unknown>)
        : { type: "object", properties: {} };

    adapters.push({
      name: qualifiedName,
      qualifiedName,
      source: "mcp",
      kind,
      mcpOpenWorld: spec.annotations?.openWorldHint === true,
      description: spec.description ?? `MCP tool ${spec.name} (${managed.name})`,
      parameters,
      execute: async (args) => {
        const result = await managed.client.callTool(
          { name: spec.name, arguments: args },
          { timeout: MCP_REQUEST_TIMEOUT_MS },
        );
        return formatCallToolResult(result);
      },
    });
  }
  return adapters;
}

export type McpHostSession = {
  tools: Tool[];
  servers: McpServerWireInfo[];
  /** Child PIDs for connected stdio servers (empty after {@link shutdown}). */
  childPids: number[];
  shutdown: () => Promise<void>;
};

/**
 * Spawn MCP servers from project config and register tool adapters (stdio v1).
 */
export async function startMcpHost(opts: {
  config: McpConfigFile;
  workspaceRoot: string;
  profile: ToolProfile;
}): Promise<McpHostSession> {
  const servers: ManagedServer[] = [];
  const tools: Tool[] = [];
  const warnings: string[] = [];

  for (const [name, entry] of Object.entries(opts.config.mcpServers)) {
    try {
      const managed = await connectServer(name, entry, opts.workspaceRoot);
      servers.push(managed);
      const serverTools = await toolsFromServer(managed, opts.profile);
      tools.push(...serverTools);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      warnings.push(`MCP server "${name}" failed to start: ${msg}`);
    }
  }

  for (const line of warnings) {
    console.error(`nhr: ${line}`);
  }

  let stopped = false;
  const shutdown = async () => {
    if (stopped) return;
    stopped = true;
    for (const s of servers) {
      try {
        await s.client.close();
      } catch {
        /* best-effort */
      }
      try {
        await s.transport.close();
      } catch {
        /* best-effort */
      }
    }
  };

  const childPids = servers
    .map((s) => s.transport.pid)
    .filter((pid): pid is number => typeof pid === "number");

  const wireInfo: McpServerWireInfo[] = servers.map((s) => ({
    name: s.name,
    protocolVersion: s.protocolVersion,
    protocolEra: s.protocolEra,
  }));

  return { tools, servers: wireInfo, childPids, shutdown };
}
