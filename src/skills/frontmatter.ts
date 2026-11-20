import { isToolProfile } from "../tools/profiles.ts";

export const STRIPPED_POLICY_FIELDS = [
  "allowed-tools",
  "allowed_tools",
  "model",
  "tools",
] as const;

export type ParsedSkillFrontmatter = {
  name: string;
  description: string;
  disableModelInvocation: boolean;
  argumentHint?: string;
  profileMin?: "read-only" | "workspace" | "full";
  strippedFields: string[];
};

export type ParseSkillFrontmatterResult =
  | { ok: true; meta: ParsedSkillFrontmatter }
  | { ok: false; error: string };

/** Split `SKILL.md` into YAML frontmatter block and markdown body. */
export function splitSkillMarkdown(source: string): { yaml: string; body: string } | null {
  const trimmed = source.startsWith("\uFEFF") ? source.slice(1) : source;
  if (!trimmed.startsWith("---")) return null;
  const end = trimmed.indexOf("\n---", 3);
  if (end === -1) return null;
  const yaml = trimmed.slice(3, end).trim();
  const body = trimmed.slice(end + 4).replace(/^\r?\n/, "");
  return { yaml, body };
}

function parseScalar(raw: string): string | boolean {
  const v = raw.trim();
  if (v === "true") return true;
  if (v === "false") return false;
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    return v.slice(1, -1);
  }
  return v;
}

/** Minimal YAML frontmatter parser for skill metadata (v1 fields only). */
export function parseSkillYaml(yaml: string): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  const lines = yaml.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!match) {
      i++;
      continue;
    }
    const key = match[1]!;
    let rest = match[2] ?? "";

    if (rest === "|" || rest === ">" || rest === "|-" || rest === ">-" || rest === "") {
      const fold = rest === ">" || rest === ">-";
      const block: string[] = [];
      i++;
      while (i < lines.length) {
        const next = lines[i]!;
        if (/^[A-Za-z0-9_-]+:\s*/.test(next) && !/^\s+/.test(next)) break;
        if (/^\s*$/.test(next) && block.length > 0) {
          const peek = lines[i + 1];
          if (peek && /^\s+/.test(peek)) {
            block.push("");
            i++;
            continue;
          }
          break;
        }
        if (fold) {
          const stripped = next.trim();
          if (stripped) block.push(stripped);
        } else {
          block.push(next.replace(/^\s{2}/, ""));
        }
        i++;
      }
      out[key] = fold ? block.join(" ") : block.join("\n");
      continue;
    }

    if (rest === "") {
      i++;
      continue;
    }

    out[key] = parseScalar(rest);
    i++;
  }
  return out;
}

export function parseSkillFrontmatter(
  source: string,
  dirName: string,
): ParseSkillFrontmatterResult {
  const split = splitSkillMarkdown(source);
  if (!split) {
    return { ok: false, error: "missing or invalid YAML frontmatter (expected leading ---)" };
  }

  const raw = parseSkillYaml(split.yaml);
  const strippedFields: string[] = [];
  for (const field of STRIPPED_POLICY_FIELDS) {
    if (field in raw) {
      strippedFields.push(field);
      delete raw[field];
    }
  }

  const nameRaw = raw.name;
  const descRaw = raw.description;
  if (typeof nameRaw !== "string" || !nameRaw.trim()) {
    return { ok: false, error: "frontmatter requires non-empty name" };
  }
  const name = nameRaw.trim();
  if (name !== dirName) {
    return {
      ok: false,
      error: `frontmatter name ${JSON.stringify(name)} must match directory ${JSON.stringify(dirName)}`,
    };
  }
  if (typeof descRaw !== "string" || !descRaw.trim()) {
    return { ok: false, error: "frontmatter requires non-empty description" };
  }

  let disableModelInvocation = false;
  const disableRaw = raw["disable-model-invocation"];
  if (disableRaw !== undefined) {
    if (typeof disableRaw !== "boolean") {
      return { ok: false, error: "disable-model-invocation must be true or false" };
    }
    disableModelInvocation = disableRaw;
  }

  let argumentHint: string | undefined;
  const hintRaw = raw["argument-hint"];
  if (hintRaw !== undefined) {
    if (typeof hintRaw !== "string" || !hintRaw.trim()) {
      return { ok: false, error: "argument-hint must be a non-empty string when set" };
    }
    argumentHint = hintRaw.trim();
  }

  let profileMin: ParsedSkillFrontmatter["profileMin"];
  const profileRaw = raw["profile-min"];
  if (profileRaw !== undefined) {
    if (typeof profileRaw !== "string" || !isToolProfile(profileRaw)) {
      return {
        ok: false,
        error: `profile-min must be one of: read-only, workspace, full`,
      };
    }
    profileMin = profileRaw;
  }

  return {
    ok: true,
    meta: {
      name,
      description: descRaw.trim(),
      disableModelInvocation,
      argumentHint,
      profileMin,
      strippedFields,
    },
  };
}