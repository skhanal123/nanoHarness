import type { ToolProfile } from "../tools/profiles.ts";
import type { SkillCatalog } from "./catalog.ts";
import { resolveSkillInvoke, resolveSkillSlashLine } from "./invoke.ts";

export type OneShotUserPromptResult =
  | { ok: true; prompt: string; skillName?: string }
  | { ok: false; error: string };

export type ResolveOneShotUserPromptOpts = {
  catalog: SkillCatalog;
  profile: ToolProfile;
  skillsEnabled: boolean;
  /** Raw `-p` value, if any. */
  prompt?: string;
  /** `--invoke <name>` with optional positionals as args. */
  invokeName?: string;
  invokeArgLine?: string;
};

/**
 * Build the user message for one-shot mode: plain prompt, `-p "/skill …"`, or `--invoke` (US-K5).
 */
export function resolveOneShotUserPrompt(
  opts: ResolveOneShotUserPromptOpts,
): OneShotUserPromptResult {
  if (opts.invokeName && opts.prompt !== undefined) {
    return { ok: false, error: "cannot use both --invoke and -p/--prompt" };
  }

  if (opts.invokeName) {
    const resolved = resolveSkillInvoke({
      catalog: opts.catalog,
      name: opts.invokeName,
      argLine: opts.invokeArgLine ?? "",
      profile: opts.profile,
      skillsEnabled: opts.skillsEnabled,
    });
    if (!resolved.ok) return { ok: false, error: resolved.error };
    return { ok: true, prompt: resolved.userMessage, skillName: resolved.skillName };
  }

  if (opts.prompt === undefined) {
    return { ok: false, error: "missing prompt (use -p or --invoke)" };
  }

  const slash = resolveSkillSlashLine(
    opts.prompt,
    opts.catalog,
    opts.profile,
    opts.skillsEnabled,
  );
  if (slash) {
    if (!slash.ok) return { ok: false, error: slash.error };
    return { ok: true, prompt: slash.userMessage, skillName: slash.skillName };
  }

  return { ok: true, prompt: opts.prompt };
}