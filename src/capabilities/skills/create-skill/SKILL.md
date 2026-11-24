---
name: create-skill
description: Scaffold a new project skill under .nano/skills with valid Agent Skills frontmatter.
profile-min: workspace
argument-hint: "<skill-name> [one-line description]"
---
# Create skill

Target: **$ARGUMENTS** (if empty, use **`ask_user`** for skill name, description, and whether the skill is **project** or **user** scoped).

You need **`--profile workspace`** or **`full`** (`write`, `mkdir`). Do not scaffold on **`read-only`**.

## Layout (nanoHarness)

| Scope | Path |
|-------|------|
| **Project (preferred for teams)** | `<workspace>/.nano/skills/<name>/SKILL.md` |
| **User (personal)** | `%USERPROFILE%\.nanoharness\skills\<name>\SKILL.md` (Windows) or `~/.config/nanoharness/skills/<name>/SKILL.md` |

**Rules**

1. Folder name and frontmatter `name` must match (lowercase, hyphens, alphanumerics).
2. Do not put policy in skills — `allowed-tools`, `model`, and `tools` are stripped. Use **`profile-min`** only.
3. Prefer **project** scope unless the user asked for personal-only skills.
4. Before writing, **`list`** / **`read`** an existing shipped skill via **`skill_read`** (e.g. `review`) for tone and structure.

## Scaffold checklist

1. Confirm **`name`** and **`description`** (catalog one-liner — when to invoke).
2. Pick **`profile-min`** if the workflow needs write or bash: `read-only` | `workspace` | `full` (default: omit or `read-only`).
3. Optional: **`argument-hint`**, **`disable-model-invocation: true`** for explicit-only skills.
4. **`mkdir`** the skill directory; **`write`** `SKILL.md` using the template below (adjust title and body).
5. Verify with **`read`**: frontmatter parses (`---` block, required `name` + `description`).

## Template

Replace placeholders; keep valid YAML.

```markdown
---
name: your-skill-name
description: When to use this skill — one sentence for the L1.5 catalog.
profile-min: read-only
argument-hint: "[optional args]"
---
# Your skill title

Scope: **$ARGUMENTS**

…workflow steps for the agent…
```

## After scaffold

Tell the user to invoke with **`/<name>`** in the REPL or **`nhr --invoke <name>`**. Remind them: skills are **prose workflows**, not MCP — register real tools in **`.nano/mcp/mcp.json`**.