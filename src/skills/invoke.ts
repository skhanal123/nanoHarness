import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolProfile } from "../tools/profiles.ts";
import type { SkillCatalog, SkillEntry } from "./catalog.ts";
import { skillByName } from "./catalog.ts";
import { splitSkillMarkdown } from "./frontmatter.ts";
import { SKILL_FILE_NAME } from "./paths.ts";

/** Harness REPL slashes — not resolved as skills (US-K4). */
export const HARNESS_SLASH_COMMANDS = new Set([
  "help",
  "clear",
  "exit",
  "quit",
  "new",
  "sessions",
  "resume",
  "title",
  "skills",
]);

const PROFILE_RANK: Record<ToolProfile, number> = {
  "read-only": 0,
  workspace: 1,
  full: 2,
};

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

export function isHarnessSlashCommand(name: string): boolean {
  return HARNESS_SLASH_COMMANDS.has(name);
}

/** Parse `/name [args…]` when the first token is not a reserved harness command. */
export function parseSkillSlashInput(
  line: string,
): { name: string; argLine: string } | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("/")) return null;
  const rest = trimmed.slice(1);
  if (!rest) return null;

  const space = rest.search(/\s/);
  const name = space === -1 ? rest : rest.slice(0, space);
  if (!SKILL_NAME_RE.test(name)) return null;
  if (isHarnessSlashCommand(name)) return null;

  const argLine = space === -1 ? "" : rest.slice(space + 1).trim();
  return { name, argLine };
}

function splitSkillArgs(argLine: string): string[] {
  const trimmed = argLine.trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/);
}

/** Expand skill body placeholders (`$ARGUMENTS`, `$1`, `$2`, …). */
export function expandSkillBody(body: string, argLine: string): string {
  const trimmedArgs = argLine.trim();
  const parts = splitSkillArgs(argLine);
  let out = body.replaceAll("$ARGUMENTS", trimmedArgs);
  for (let i = 0; i < parts.length; i++) {
    out = out.replaceAll(`$${i + 1}`, parts[i]!);
  }
  return out;
}

function readSkillMarkdownBody(entry: SkillEntry): string {
  const skillPath = join(entry.rootDir, SKILL_FILE_NAME);
  const source = readFileSync(skillPath, "utf8");
  const split = splitSkillMarkdown(source);
  if (!split) {
    throw new Error(`missing or invalid YAML frontmatter in ${SKILL_FILE_NAME}`);
  }
  return split.body;
}

function profileMeetsMin(current: ToolProfile, min?: ToolProfile): boolean {
  if (!min) return true;
  return PROFILE_RANK[current] >= PROFILE_RANK[min];
}

export type SkillInvokeResult =
  | { ok: true; userMessage: string; skillName: string }
  | { ok: false; error: string };

export type ResolveSkillInvokeOpts = {
  catalog: SkillCatalog;
  name: string;
  argLine?: string;
  profile: ToolProfile;
  /** When false (`--no-skills`), invoke is denied. */
  skillsEnabled?: boolean;
};

/**
 * Resolve a skill name + args to the user message sent to `runAgent` (US-K2/K4).
 */
export function resolveSkillInvoke(opts: ResolveSkillInvokeOpts): SkillInvokeResult {
  if (opts.skillsEnabled === false) {
    return { ok: false, error: "skills are disabled (--no-skills)" };
  }

  const entry = skillByName(opts.catalog, opts.name);
  if (!entry) {
    return {
      ok: false,
      error: `unknown skill ${JSON.stringify(opts.name)} (see /skills or run with skills enabled)`,
    };
  }

  if (!profileMeetsMin(opts.profile, entry.profileMin)) {
    return {
      ok: false,
      error: `skill ${JSON.stringify(opts.name)} requires --profile ${entry.profileMin} or higher (current: ${opts.profile})`,
    };
  }

  let body: string;
  try {
    body = readSkillMarkdownBody(entry);
  } catch (e) {
    return {
      ok: false,
      error: `cannot load skill ${JSON.stringify(opts.name)}: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  const argLine = opts.argLine ?? "";
  const expanded = expandSkillBody(body, argLine).trim();
  const hint =
    entry.argumentHint && !argLine.trim()
      ? `\n\n(Argument hint: ${entry.argumentHint})`
      : "";

  const userMessage = [
    `<!-- nhr-skill-invoke: ${entry.name} -->`,
    expanded || `(Skill ${entry.name} invoked with no body text.)`,
    hint,
  ]
    .join("\n")
    .trim();

  return { ok: true, userMessage, skillName: entry.name };
}

export function resolveSkillSlashLine(
  line: string,
  catalog: SkillCatalog,
  profile: ToolProfile,
  skillsEnabled = true,
): SkillInvokeResult | null {
  const parsed = parseSkillSlashInput(line);
  if (!parsed) return null;
  return resolveSkillInvoke({
    catalog,
    name: parsed.name,
    argLine: parsed.argLine,
    profile,
    skillsEnabled,
  });
}

export function formatSkillCatalogList(catalog: SkillCatalog): string {
  if (catalog.entries.size === 0) {
    return "No skills in the catalog (--no-skills or none discovered).\n";
  }
  const lines = ["Skills (invoke with /<name> [args], or nhr --invoke <name>):\n"];
  for (const name of [...catalog.entries.keys()].sort()) {
    const e = catalog.entries.get(name)!;
    const hint = e.argumentHint ? `  args: ${e.argumentHint}` : "";
    const profileLine = e.profileMin ? `  profile-min: ${e.profileMin}` : "";
    lines.push(`  /${name}  [${e.scope}]  ${e.description}`);
    if (hint) lines.push(hint);
    if (profileLine) lines.push(profileLine);
  }
  lines.push("");
  return lines.join("\n");
}