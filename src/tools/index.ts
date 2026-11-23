import type { Tool, ToolDefinition } from "../types.ts";
import { toolKind } from "./meta.ts";

import { bashTool } from "./bash.ts";
import { readTool } from "./read.ts";
import { listTool } from "./list.ts";
import { findTool } from "./find.ts";
import { searchTool } from "./search.ts";
import { statTool } from "./stat.ts";
import { headTool, tailTool } from "./head.ts";
import { wcTool } from "./wc.ts";
import { writeTool } from "./write.ts";
import { editTool } from "./edit.ts";
import { mkdirTool } from "./mkdir.ts";
import { skillReadTool } from "./skill-read.ts";
import { askUserTool } from "./ask-user.ts";

function withKind(tool: ToolDefinition): Tool {
  return { ...tool, kind: toolKind(tool.name) };
}

// Read-only tools first, then the ones that change files, then bash (the escape hatch).
export const tools: Tool[] = [
  // look around
  withKind(listTool),
  withKind(findTool),
  withKind(searchTool),
  withKind(statTool),
  withKind(wcTool),
  // read
  withKind(readTool),
  withKind(skillReadTool),
  withKind(askUserTool),
  withKind(headTool),
  withKind(tailTool),
  // change
  withKind(writeTool),
  withKind(editTool),
  withKind(mkdirTool),
  // anything else
  withKind(bashTool),
];

export const toolsByName: Record<string, Tool> = Object.fromEntries(tools.map((t) => [t.name, t]));

export {
  bashTool,
  readTool,
  listTool,
  findTool,
  searchTool,
  statTool,
  headTool,
  tailTool,
  wcTool,
  writeTool,
  editTool,
  mkdirTool,
  skillReadTool,
  askUserTool,
};
