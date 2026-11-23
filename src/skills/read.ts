import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { skillByName } from "./catalog.ts";
import { SKILL_MD_MAX_BYTES } from "./limits.ts";
import { profileMeetsMin } from "./policy.ts";
import { getSkillRuntime, userInvokedSkill } from "./runtime.ts";

export const SKILL_READ_MAX_BYTES = SKILL_MD_MAX_BYTES;

export class SkillPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillPathError";
  }
}

/** Resolve a relative path under a skill folder jail (US-K3). */
export function resolveUnderSkillRoot(rootDir: string, relPath: string): string {
  const raw = typeof relPath === "string" ? relPath.trim() : "";
  if (!raw) throw new SkillPathError("path is required");
  const normalized = raw.replace(/\\/g, "/").replace(/^\//, "");
  if (normalized.includes("..") || normalized.split("/").some((p) => p === "..")) {
    throw new SkillPathError(`path must stay inside the skill folder: ${JSON.stringify(raw)}`);
  }
  const abs = resolve(rootDir, normalized);
  const rel = relative(rootDir, abs);
  if (rel.startsWith("..") || (rel !== "" && isAbsolute(rel))) {
    throw new SkillPathError(`path escapes skill folder: ${JSON.stringify(raw)}`);
  }
  return abs;
}

export type SkillReadResult = { ok: true; content: string } | { ok: false; error: string };

/**
 * Read a file under a skill directory with profile and explicit-only gates (US-K3).
 */
export async function executeSkillRead(args: Record<string, unknown>): Promise<SkillReadResult> {
  const runtime = getSkillRuntime();
  if (!runtime?.skillsEnabled) {
    return { ok: false, error: "skills are disabled (--no-skills)" };
  }

  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return { ok: false, error: "name is required" };

  const relFile =
    typeof args.path === "string" && args.path.trim() ? args.path.trim() : "SKILL.md";

  const entry = skillByName(runtime.catalog, name);
  if (!entry) {
    return { ok: false, error: `unknown skill ${JSON.stringify(name)}` };
  }

  if (!profileMeetsMin(runtime.profile, entry.profileMin)) {
    return {
      ok: false,
      error: `skill ${JSON.stringify(name)} requires --profile ${entry.profileMin} or higher (current: ${runtime.profile})`,
    };
  }

  if (entry.disableModelInvocation && !userInvokedSkill(name)) {
    return {
      ok: false,
      error: `skill ${JSON.stringify(name)} is explicit-only (disable-model-invocation); user must invoke /${name} or --invoke first`,
    };
  }

  let abs: string;
  try {
    abs = resolveUnderSkillRoot(entry.rootDir, relFile);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }

  try {
    const st = await stat(abs);
    if (!st.isFile()) {
      return { ok: false, error: `${JSON.stringify(relFile)} is not a file` };
    }
    if (st.size > SKILL_READ_MAX_BYTES) {
      return {
        ok: false,
        error: `file is ${st.size} bytes (max ${SKILL_READ_MAX_BYTES})`,
      };
    }
    const content = await readFile(abs, "utf8");
    return { ok: true, content };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}