import type { Tool } from "../types.ts";
import { tools, toolsByName } from "./index.ts";

/** Tool sets for Phase G P0 — model only receives tools allowed by the active profile. */
export const PROFILE_NAMES = ["read-only", "workspace", "full"] as const;
export type ToolProfile = (typeof PROFILE_NAMES)[number];

const READ_ONLY_TOOL_NAMES = [
  "list",
  "find",
  "search",
  "stat",
  "wc",
  "read",
  "head",
  "tail",
  "skill_read",
  "ask_user",
] as const;

const WORKSPACE_TOOL_NAMES = [
  ...READ_ONLY_TOOL_NAMES,
  "write",
  "edit",
  "mkdir",
] as const;

const PROFILE_TOOL_NAMES: Record<ToolProfile, readonly string[]> = {
  "read-only": READ_ONLY_TOOL_NAMES,
  workspace: WORKSPACE_TOOL_NAMES,
  full: Object.keys(toolsByName),
};

export function isToolProfile(value: string): value is ToolProfile {
  return (PROFILE_NAMES as readonly string[]).includes(value);
}

/** Tools registered for the provider and agent loop for this profile. */
export function toolsForProfile(profile: ToolProfile): Tool[] {
  const allowed = new Set(PROFILE_TOOL_NAMES[profile]);
  const selected = tools.filter((t) => allowed.has(t.name));
  if (selected.length !== allowed.size) {
    const missing = [...allowed].filter((n) => !selected.some((t) => t.name === n));
    throw new Error(`nhr: profile "${profile}" references unknown tools: ${missing.join(", ")}`);
  }
  return selected;
}

export const DEFAULT_TOOL_PROFILE: ToolProfile = "workspace";

/** Remove shell tool from a tool list (--no-bash / hard guarantee the model never sees bash). */
export function withoutBash(tools: Tool[]): Tool[] {
  return tools.filter((t) => t.name !== "bash");
}
