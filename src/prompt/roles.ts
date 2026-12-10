import type { ToolProfile } from "../tools/profiles.ts";

export const DEFAULT_ROLE_ID = "default";

export const SHIPPED_ROLE_IDS = [
  "default",
  "orchestrator",
  "reviewer",
  "explorer",
  "documenter",
  "tester",
] as const;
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
  explorer: { id: "explorer", profileCeiling: "read-only", canDelegate: false },
  documenter: { id: "documenter", profileCeiling: "workspace", canDelegate: false },
  tester: { id: "tester", profileCeiling: "full", canDelegate: false },
};

/** Worker role cards the orchestrator may pass as `delegate_task.role_id`. */
export function workerRoleIds(): ShippedRoleId[] {
  return SHIPPED_ROLE_IDS.filter((id) => !ROLE_SPECS[id].canDelegate);
}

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