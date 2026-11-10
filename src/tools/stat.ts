import { lstat, readdir, readlink, stat } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { formatBytes, formatDate, formatMode, relPath, resolvePath } from "./util.ts";

function toList(args: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (typeof args.path === "string" && args.path.trim()) out.push(args.path);
  if (Array.isArray(args.paths)) for (const p of args.paths) if (typeof p === "string" && p.trim()) out.push(p);
  return out;
}

export const statTool: ToolDefinition = {
  name: "stat",
  description:
    "Show details about files or folders: type, size, permissions and timestamps, plus entry count for folders and target for symlinks.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Path to inspect" },
      paths: { type: "array", items: { type: "string" }, description: "Several paths to inspect at once" },
    },
    required: [],
  },
  async execute(args) {
    const targets = toList(args);
    if (!targets.length) throw new Error("pass a path (or paths) to inspect");

    const blocks: string[] = [];
    for (const target of targets) {
      const abs = resolvePath(target);
      const rel = relPath(abs);
      let info;
      let link;
      try {
        info = await stat(abs);
        link = await lstat(abs);
      } catch (e) {
        blocks.push(`${rel}\ncannot stat: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }

      const type = info.isDirectory() ? "folder" : info.isSymbolicLink() || !info.isFile() ? "other" : "file";
      const rows = [`${rel}`, `type: ${type}`, `size: ${formatBytes(info.size)} (${info.size} bytes)`];
      rows.push(`mode: ${(info.mode & 0o7777).toString(8).padStart(4, "0")} (${formatMode(info.mode)})`);
      rows.push(`modified: ${formatDate(info.mtime)}`);
      rows.push(`created: ${formatDate(info.birthtime)}`);
      rows.push(`accessed: ${formatDate(info.atime)}`);

      if (info.isDirectory()) {
        try {
          rows.push(`entries: ${(await readdir(abs)).length}`);
        } catch {}
      }
      if (link.isSymbolicLink()) {
        try {
          rows.push(`symlink -> ${await readlink(abs)}`);
        } catch {}
      }
      blocks.push(rows.join("\n"));
    }
    return blocks.join("\n\n");
  },
};
