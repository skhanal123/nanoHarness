import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ToolDefinition } from "../types.ts";
import { formatBytes, relPath, resolvePath } from "./util.ts";

export const writeTool: ToolDefinition = {
  name: "write",
  description:
    "Create a file or overwrite it completely. Missing parent folders are created. Use `edit` instead for small changes to an existing file.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File to write, relative to the current folder" },
      content: { type: "string", description: "Full contents of the file" },
    },
    required: ["path", "content"],
  },
  async execute(args) {
    if (typeof args.path !== "string" || !args.path.trim()) throw new Error("path is required");
    if (typeof args.content !== "string") throw new Error("content is required (pass an empty string to empty the file)");

    const abs = resolvePath(args.path);
    const existing = await stat(abs).catch(() => null);
    if (existing?.isDirectory()) throw new Error(`${relPath(abs)} is a folder`);

    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, args.content, "utf8");

    const lines = args.content === "" ? 0 : args.content.split("\n").length;
    const action = existing ? "overwrote" : "created";
    return `${action} ${relPath(abs)} (${lines} lines, ${formatBytes(Buffer.byteLength(args.content))})`;
  },
};
