import { readFile, stat } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { isBinary, num, relPath, resolvePath } from "./util.ts";

/** Show the first or last `count` lines of a file without dragging in the whole thing. */
async function slice(abs: string, count: number, fromEnd: boolean): Promise<string> {
  const info = await stat(abs).catch(() => null);
  if (!info) throw new Error(`no such file: ${relPath(abs)}`);
  if (info.isDirectory()) throw new Error(`${relPath(abs)} is a folder, not a file`);

  const text = await readFile(abs, "utf8");
  if (isBinary(text)) return `[binary file: ${relPath(abs)}, ${info.size} bytes, contents not shown]`;
  if (text.length === 0) return `[${relPath(abs)} is empty]`;

  const raw = text.split(/\r?\n/);
  const lines = raw.at(-1) === "" ? raw.slice(0, -1) : raw; // drop the "line" a trailing newline invents
  const total = lines.length;
  const picked = fromEnd ? lines.slice(-count) : lines.slice(0, count);
  const start = fromEnd ? Math.max(1, total - picked.length + 1) : 1;
  const end = start + picked.length - 1;

  return `${picked.join("\n")}\n[${relPath(abs)} lines ${start}-${end} of ${total}]`;
}

function lineCount(args: Record<string, unknown>): number {
  return Math.max(1, num(args.lines, 50));
}

export const headTool: ToolDefinition = {
  name: "head",
  description: "Show the first lines of a file (default 50) without reading the whole file into the conversation.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File to read" },
      lines: { type: "number", description: "How many lines to show (default 50)" },
    },
    required: ["path"],
  },
  async execute(args) {
    return slice(resolvePath(args.path), lineCount(args), false);
  },
};

export const tailTool: ToolDefinition = {
  name: "tail",
  description: "Show the last lines of a file (default 50). Handy for logs and generated files.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File to read" },
      lines: { type: "number", description: "How many lines to show (default 50)" },
    },
    required: ["path"],
  },
  async execute(args) {
    return slice(resolvePath(args.path), lineCount(args), true);
  },
};
