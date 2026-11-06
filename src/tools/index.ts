import type { Tool } from "../types.ts";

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

// Read-only tools first, then the ones that change files, then bash (the escape hatch).
export const tools: Tool[] = [
  // look around
  listTool,
  findTool,
  searchTool,
  statTool,
  wcTool,
  // read
  readTool,
  headTool,
  tailTool,
  // change
  writeTool,
  editTool,
  mkdirTool,
  // anything else
  bashTool,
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
};
