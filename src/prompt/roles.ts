import type { ToolProfile } from "../tools/profiles.ts";

export const DEFAULT_ROLE_ID = "default";

export const SHIPPED_ROLE_IDS = ["default", "orchestrator", "reviewer"] as const;
export type ShippedRoleId = (typeof SHIPPED_ROLE_IDS)[number];

export type RoleSpec = {
  id: ShippedRoleId;
  profileCeiling: ToolProfile;
  canDelegate: boolean;
};

const ROLE_SPECS: Record<ShippedRoleId, RoleSpec> = {
  default: { id: "default", profileCeiling: "full", canDelegate: false },
  orchestrator: { id: "orchestrator", profileCeiling: "full", canDelegate: true },
  reviewer: { id: "reviewer", profileCeiling: "read-only", canDelegate: false },
};

export function roleSpec(roleId: string): RoleSpec {
  const spec = ROLE_SPECS[roleId as ShippedRoleId];
  if (!spec) {
    throw new Error(`Unknown role id: ${roleId}`);
  }
  return spec;
}

export function isShippedRoleId(value: string): value is ShippedRoleId {
  return (SHIPPED_ROLE_IDS as readonly string[]).includes(value);
}