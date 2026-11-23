import type { ToolDefinition } from "../types.ts";
import { executeSkillRead } from "../skills/read.ts";

export const skillReadTool: ToolDefinition = {
  name: "skill_read",
  description:
    "Read a file from a named skill folder (default SKILL.md). Paths are jailed to that skill's directory; explicit-only skills require a user /name invoke first.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Skill name from the catalog" },
      path: {
        type: "string",
        description: "File relative to the skill folder (default: SKILL.md)",
      },
    },
    required: ["name"],
  },
  async execute(args) {
    const result = await executeSkillRead(args);
    if (!result.ok) throw new Error(result.error);
    return result.content;
  },
};