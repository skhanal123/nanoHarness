import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { userStateDir } from "../config/state-path.ts";
import { NANO_PROJECT_DIR } from "../mcp/paths.ts";

export const SKILL_FILE_NAME = "SKILL.md";

/** Workspace-local skills (highest merge precedence). */
export const PROJECT_SKILLS_REL = join(NANO_PROJECT_DIR, "skills");

export function projectSkillsDir(workspaceRoot: string): string {
  return join(workspaceRoot, PROJECT_SKILLS_REL);
}

/** Shown in help / docs. */
export function projectSkillsDirHint(): string {
  return PROJECT_SKILLS_REL.replace(/\\/g, "/");
}

/** Personal skills directory (`NHR_USER_SKILLS_DIR` overrides). */
export function userSkillsDir(): string {
  const override = process.env.NHR_USER_SKILLS_DIR;
  if (override) return override;
  return join(userStateDir(), "skills");
}

export function userSkillsDirHint(): string {
  if (process.env.NHR_USER_SKILLS_DIR) return "$NHR_USER_SKILLS_DIR";
  return process.platform === "win32"
    ? "%USERPROFILE%\\.nanoharness\\skills\\"
    : "~/.config/nanoharness/skills/";
}

const shippedSkillsRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "capabilities",
  "skills",
);

/** Shipped package skills (lowest merge precedence). */
export function shippedSkillsDir(): string {
  return shippedSkillsRoot;
}

export function shippedSkillsDirExists(): boolean {
  return existsSync(shippedSkillsRoot);
}