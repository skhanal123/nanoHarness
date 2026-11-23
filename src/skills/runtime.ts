import type { ToolProfile } from "../tools/profiles.ts";
import type { SkillCatalog } from "./catalog.ts";

export type SkillRuntimeConfig = {
  catalog: SkillCatalog;
  profile: ToolProfile;
  skillsEnabled: boolean;
};

let config: SkillRuntimeConfig | undefined;
/** Skills the user explicitly invoked this REPL turn or one-shot run (US-K3). */
let userInvokedSkills = new Set<string>();

export function setSkillRuntime(next: SkillRuntimeConfig): void {
  config = next;
  userInvokedSkills = new Set();
}

export function getSkillRuntime(): SkillRuntimeConfig | undefined {
  return config;
}

/** Reset per user-message turn; mark at most one skill when expand succeeds. */
export function beginUserTurnSkills(invokedSkillName?: string): void {
  userInvokedSkills = new Set();
  if (invokedSkillName) userInvokedSkills.add(invokedSkillName);
}

export function endUserTurnSkills(): void {
  userInvokedSkills = new Set();
}

export function userInvokedSkill(name: string): boolean {
  return userInvokedSkills.has(name);
}