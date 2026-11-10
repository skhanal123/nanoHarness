import { readFile } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { resolvePath } from "./util.ts";

export const readTool: ToolDefinition = {
  name: "read",
  description: "Read a file",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path to the file, relative to the workspace root" },
    },
    required: ["path"],
  },
  async execute(args) {
    if (typeof args.path !== "string" || !args.path.trim()) throw new Error("path is required");
    return readFile(resolvePath(args.path), "utf-8");
  },
};