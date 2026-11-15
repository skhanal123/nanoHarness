import { existsSync, readFileSync } from "node:fs";
import {
  LEGACY_ROOT_MCP_FILENAME,
  PROJECT_MCP_REL,
  projectMcpPaths,
} from "./paths.ts";

/** Single stdio MCP server entry (Cursor / Claude Code compatible). */
export type McpServerEntry = {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
};

export type McpConfigFile = {
  mcpServers: Record<string, McpServerEntry>;
};

/** @deprecated Use {@link PROJECT_MCP_REL} or {@link LEGACY_ROOT_MCP_FILENAME}. */
export const PROJECT_MCP_FILENAME = LEGACY_ROOT_MCP_FILENAME;

export type ProjectMcpConfigSource = "nano" | "legacy-root";

export type ResolvedProjectMcpConfig = {
  config: McpConfigFile;
  /** Absolute path to the file that was loaded. */
  path: string;
  source: ProjectMcpConfigSource;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseServerEntry(name: string, raw: unknown): McpServerEntry {
  if (!isRecord(raw)) {
    throw new Error(`nhr: mcpServers.${name} must be an object`);
  }
  const command = raw.command;
  if (typeof command !== "string" || command.trim() === "") {
    throw new Error(`nhr: mcpServers.${name}.command must be a non-empty string`);
  }
  let args: string[] | undefined;
  if (raw.args !== undefined) {
    if (!Array.isArray(raw.args) || raw.args.some((a) => typeof a !== "string")) {
      throw new Error(`nhr: mcpServers.${name}.args must be an array of strings`);
    }
    args = raw.args;
  }
  let env: Record<string, string> | undefined;
  if (raw.env !== undefined) {
    if (!isRecord(raw.env) || Object.values(raw.env).some((v) => typeof v !== "string")) {
      throw new Error(`nhr: mcpServers.${name}.env must be an object of string values`);
    }
    env = raw.env as Record<string, string>;
  }
  let cwd: string | undefined;
  if (raw.cwd !== undefined) {
    if (typeof raw.cwd !== "string" || raw.cwd.trim() === "") {
      throw new Error(`nhr: mcpServers.${name}.cwd must be a non-empty string`);
    }
    cwd = raw.cwd;
  }
  return { command, args, env, cwd };
}

export function parseMcpConfigJson(text: string, label: string): McpConfigFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`nhr: ${label}: invalid JSON`);
  }
  if (!isRecord(parsed) || !isRecord(parsed.mcpServers)) {
    throw new Error(`nhr: ${label}: expected top-level "mcpServers" object`);
  }
  const mcpServers: Record<string, McpServerEntry> = {};
  for (const [name, entry] of Object.entries(parsed.mcpServers)) {
    if (name.trim() === "") {
      throw new Error(`nhr: ${label}: mcpServers keys must be non-empty`);
    }
    mcpServers[name] = parseServerEntry(name, entry);
  }
  return { mcpServers };
}

/**
 * Resolve project MCP config: `.nano/mcp/mcp.json` first, then root `.mcp.json`.
 * When both exist, the `.nano` file wins.
 */
export function resolveProjectMcpConfig(
  workspaceRoot: string,
): ResolvedProjectMcpConfig | null {
  const { canonical, legacy } = projectMcpPaths(workspaceRoot);
  if (existsSync(canonical)) {
    const text = readFileSync(canonical, "utf8");
    return {
      config: parseMcpConfigJson(text, PROJECT_MCP_REL),
      path: canonical,
      source: "nano",
    };
  }
  if (existsSync(legacy)) {
    const text = readFileSync(legacy, "utf8");
    return {
      config: parseMcpConfigJson(text, LEGACY_ROOT_MCP_FILENAME),
      path: legacy,
      source: "legacy-root",
    };
  }
  return null;
}

/** @deprecated Prefer {@link resolveProjectMcpConfig}. */
export function loadProjectMcpConfig(workspaceRoot: string): McpConfigFile | null {
  return resolveProjectMcpConfig(workspaceRoot)?.config ?? null;
}
