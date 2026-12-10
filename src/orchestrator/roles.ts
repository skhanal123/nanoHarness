import {
  DEFAULT_ROLE_ID,
  isShippedRoleId,
  roleSpec,
  SHIPPED_ROLE_IDS,
  type ShippedRoleId,
} from "../prompt/roles.ts";
import { type ToolProfile, isToolProfile } from "../tools/profiles.ts";

export type { ShippedRoleId };
export { SHIPPED_ROLE_IDS, DEFAULT_ROLE_ID, isShippedRoleId, roleSpec };

/** Session-level orchestration mode (distinct from harness `repl` | `one-shot`). */
export type AgentMode = "single" | "orchestrator" | "worker";

const PROFILE_RANK: Record<ToolProfile, number> = {
  "read-only": 0,
  workspace: 1,
  full: 2,
};

/** Effective worker profile = min(parent session profile, role ceiling). */
export function effectiveProfileForRole(
  parentProfile: ToolProfile,
  roleId: string,
): ToolProfile {
  const ceiling = roleSpec(roleId).profileCeiling;
  return PROFILE_RANK[parentProfile] <= PROFILE_RANK[ceiling]
    ? parentProfile
    : ceiling;
}

export function isAgentMode(value: string): value is AgentMode {
  return value === "single" || value === "orchestrator" || value === "worker";
}

export function orchestratorRoleIdForMode(agentMode: AgentMode): ShippedRoleId {
  return agentMode === "orchestrator" ? "orchestrator" : DEFAULT_ROLE_ID;
}

export function assertOrchestratorCompatible(
  agentMode: AgentMode,
  profile: string,
): void {
  if (agentMode !== "orchestrator") return;
  if (!isToolProfile(profile)) return;
  if (profile === "read-only") {
    throw new Error(
      "--mode orchestrator cannot be used with --profile read-only (nested delegation requires a non-read-only parent session profile)",
    );
  }
}