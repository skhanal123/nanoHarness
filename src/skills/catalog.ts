import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { parseSkillFrontmatter } from "./frontmatter.ts";
import {
  projectSkillsDir,
  shippedSkillsDir,
  shippedSkillsDirExists,
  SKILL_FILE_NAME,
  userSkillsDir,
} from "./paths.ts";

export type SkillScope = "shipped" | "user" | "project";

export type SkillEntry = {
  name: string;
  description: string;
  scope: SkillScope;
  /** Absolute path to the skill folder (jail root for `skill_read`). */
  rootDir: string;
  disableModelInvocation: boolean;
  argumentHint?: string;
  profileMin?: "read-only" | "workspace" | "full";
};

export type SkillCatalog = {
  /** Merged catalog; project layer wins on name clashes. */
  entries: Map<string, SkillEntry>;
  /** Non-fatal issues while loading (stderr at startup). */
  warnings: string[];
};

/** Max skills in the merged catalog (v1). */
export const SKILL_CATALOG_MAX_ENTRIES = 128;

/** Max `SKILL.md` size per skill at discovery time. */
export const SKILL_MD_MAX_BYTES = 128 * 1024;

export type LoadSkillCatalogOpts = {
  workspaceRoot: string;
  /** When false, returns an empty catalog (US-K5 `--no-skills`). */
  enabled?: boolean;
};

function discoverSkillDirs(skillsRoot: string): string[] {
  if (!existsSync(skillsRoot)) return [];
  let names: string[];
  try {
    names = readdirSync(skillsRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
  return names.map((name) => join(skillsRoot, name));
}

function loadSkillFromDir(
  skillDir: string,
  scope: SkillScope,
  skillName: string,
): { entry?: SkillEntry; warnings: string[] } {
  const warnings: string[] = [];
  const prefix = `nhr: skill ${JSON.stringify(skillName)} (${scope})`;
  const skillPath = join(skillDir, SKILL_FILE_NAME);

  if (!existsSync(skillPath)) {
    warnings.push(`${prefix}: skipped — missing ${SKILL_FILE_NAME}`);
    return { warnings };
  }

  let buf: Buffer;
  try {
    const st = statSync(skillPath);
    if (!st.isFile()) {
      warnings.push(`${prefix}: skipped — ${SKILL_FILE_NAME} is not a file`);
      return { warnings };
    }
    if (st.size > SKILL_MD_MAX_BYTES) {
      warnings.push(
        `${prefix}: skipped — ${SKILL_FILE_NAME} is ${st.size} bytes (max ${SKILL_MD_MAX_BYTES})`,
      );
      return { warnings };
    }
    buf = readFileSync(skillPath);
  } catch (e) {
    warnings.push(
      `${prefix}: skipped — cannot read ${SKILL_FILE_NAME}: ${e instanceof Error ? e.message : String(e)}`,
    );
    return { warnings };
  }

  const parsed = parseSkillFrontmatter(buf.toString("utf8"), skillName);
  if (!parsed.ok) {
    warnings.push(`${prefix}: skipped — ${parsed.error}`);
    return { warnings };
  }

  for (const field of parsed.meta.strippedFields) {
    warnings.push(`${prefix}: ignored frontmatter field ${JSON.stringify(field)}`);
  }

  const entry: SkillEntry = {
    name: parsed.meta.name,
    description: parsed.meta.description,
    scope,
    rootDir: skillDir,
    disableModelInvocation: parsed.meta.disableModelInvocation,
    argumentHint: parsed.meta.argumentHint,
    profileMin: parsed.meta.profileMin,
  };
  return { entry, warnings };
}

function loadLayer(
  skillsRoot: string,
  scope: SkillScope,
): { entries: SkillEntry[]; warnings: string[] } {
  const warnings: string[] = [];
  const entries: SkillEntry[] = [];
  for (const dir of discoverSkillDirs(skillsRoot)) {
    const dirName = basename(dir);
    const { entry, warnings: w } = loadSkillFromDir(dir, scope, dirName);
    warnings.push(...w);
    if (entry) entries.push(entry);
  }
  return { entries, warnings };
}

function mergeLayers(
  layers: { scope: SkillScope; entries: SkillEntry[] }[],
): Map<string, SkillEntry> {
  const merged = new Map<string, SkillEntry>();
  for (const layer of layers) {
    for (const entry of layer.entries) {
      merged.set(entry.name, { ...entry, scope: layer.scope });
    }
  }
  return merged;
}

/**
 * Discover shipped, user, and workspace skills; merge package → user → project (US-K1).
 * Invalid skills are skipped with stderr warnings; the run continues.
 */
export function loadSkillCatalog(opts: LoadSkillCatalogOpts): SkillCatalog {
  if (opts.enabled === false) {
    return { entries: new Map(), warnings: [] };
  }

  const warnings: string[] = [];
  const layerRoots: { scope: SkillScope; root: string }[] = [
    { scope: "shipped", root: shippedSkillsDir() },
    { scope: "user", root: userSkillsDir() },
    { scope: "project", root: projectSkillsDir(opts.workspaceRoot) },
  ];

  const layers: { scope: SkillScope; entries: SkillEntry[] }[] = [];
  for (const { scope, root } of layerRoots) {
    if (scope === "shipped" && !shippedSkillsDirExists()) {
      continue;
    }
    const layer = loadLayer(root, scope);
    warnings.push(...layer.warnings);
    layers.push({ scope, entries: layer.entries });
  }

  let entries = mergeLayers(layers);
  if (entries.size > SKILL_CATALOG_MAX_ENTRIES) {
    const names = [...entries.keys()].sort();
    const keep = new Set(names.slice(0, SKILL_CATALOG_MAX_ENTRIES));
    for (const name of names) {
      if (!keep.has(name)) entries.delete(name);
    }
    warnings.push(
      `nhr: skill catalog has more than ${SKILL_CATALOG_MAX_ENTRIES} entries; keeping the first ${SKILL_CATALOG_MAX_ENTRIES} by name`,
    );
  }

  return { entries, warnings };
}

export function skillByName(catalog: SkillCatalog, name: string): SkillEntry | undefined {
  return catalog.entries.get(name);
}

export function catalogSkillNames(catalog: SkillCatalog): string[] {
  return [...catalog.entries.keys()].sort();
}