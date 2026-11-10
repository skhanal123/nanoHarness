import { stat } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { truncateHead } from "./truncate.ts";
import { buildIgnore, formatBytes, num, relPath, resolvePath, walk } from "./util.ts";

export const listTool: ToolDefinition = {
  name: "list",
  description:
    "List files and folders. Set recursive=true to walk subfolders as an indented tree with file sizes. " +
    "node_modules and .git are skipped unless you pass your own ignore list.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: 'Folder to list, relative to the current folder (default ".")' },
      recursive: { type: "boolean", description: "Walk subfolders too (default false)" },
      depth: { type: "number", description: "Maximum depth when recursive (default 3)" },
      ignore: {
        type: "array",
        items: { type: "string" },
        description: "Glob patterns to skip. Pass [] to disable the defaults (node_modules, .git, ...).",
      },
      includeHidden: { type: "boolean", description: "Include dotfiles such as .env (default true)" },
      limit: { type: "number", description: "Maximum number of entries to return (default 500)" },
    },
    required: [],
  },
  async execute(args) {
    const root = resolvePath(args.path);
    const recursive = args.recursive === true;
    const maxDepth = recursive ? Math.max(1, num(args.depth, 3)) : 1;
    const includeHidden = args.includeHidden !== false;
    const limit = Math.max(1, num(args.limit, 500));
    const ignore = buildIgnore(args.ignore, includeHidden);

    let info;
    try {
      info = await stat(root);
    } catch {
      throw new Error(`no such path: ${relPath(root)}`);
    }

    if (!info.isDirectory()) {
      return `${relPath(root)}  (${formatBytes(info.size)})`;
    }

    const lines: string[] = [`${relPath(root)}/`];
    let shown = 0;
    let truncated = false;

    for await (const entry of walk(root, { maxDepth, ignore })) {
      if (shown >= limit) {
        truncated = true;
        break;
      }
      shown++;
      const indent = "  ".repeat(entry.depth);
      const label = entry.isDir ? `${entry.name}/` : entry.isSymlink ? `${entry.name}@` : entry.name;
      const size = entry.isDir || entry.isSymlink ? "" : `  (${formatBytes(entry.size)})`;
      lines.push(`${indent}${label}${size}`);
    }

    if (shown === 0) lines.push("  (empty)");
    if (truncated) lines.push(`[truncated: stopped after ${limit} entries]`);
    return truncateHead(lines.join("\n"));
  },
};
