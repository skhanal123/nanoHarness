import { mkdir, stat } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { relPath, resolvePath } from "./util.ts";

export const mkdirTool: ToolDefinition = {
  name: "mkdir",
  description: "Create a folder, including any missing parent folders. Does nothing if it already exists.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Folder to create" },
    },
    required: ["path"],
  },
  async execute(args) {
    if (typeof args.path !== "string" || !args.path.trim()) throw new Error("path is required");
    const abs = resolvePath(args.path);
    const before = await stat(abs).catch(() => null);
    if (before) return `${relPath(abs)} already exists${before.isDirectory() ? " (folder)" : " (file)"}`;
    await mkdir(abs, { recursive: true });
    return `created folder ${relPath(abs)}/`;
  },
};
