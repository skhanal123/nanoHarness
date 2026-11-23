import type { ToolProfile } from "../tools/profiles.ts";

const PROFILE_RANK: Record<ToolProfile, number> = {
  "read-only": 0,
  workspace: 1,
  full: 2,
};

export function profileMeetsMin(current: ToolProfile, min?: ToolProfile): boolean {
  if (!min) return true;
  return PROFILE_RANK[current] >= PROFILE_RANK[min];
}