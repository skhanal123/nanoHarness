import { readFile, stat } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { isBinary, makeMatcher, relPath, resolvePath, walk } from "./util.ts";

const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Count lines, words and bytes for a single file. */
async function countFile(abs: string): Promise<{ lines: number; words: number; bytes: number } | null> {
  const info = await stat(abs);
  if (!info.isFile() || info.size > MAX_FILE_BYTES) return null;
  const text = await readFile(abs, "utf8");
  if (isBinary(text)) return { lines: 0, words: 0, bytes: info.size };
  const lines = text.length === 0 ? 0 : text.split(/\r?\n/).length - (text.endsWith("\n") ? 1 : 0);
  const words = text.split(/\s+/).filter(Boolean).length;
  return { lines, words, bytes: info.size };
}

export const wcTool: ToolDefinition = {
  name: "wc",
  description:
    "Count lines, words and bytes for one or more files or globs (like `wc -l`). Useful to size up a file before reading it.",
  parameters: {
    type: "object",
    properties: {
      paths: {
        type: "array",
        items: { type: "string" },
        description: "Files, folders or globs such as 'src/**/*.ts'",
      },
      includeHidden: { type: "boolean", description: "Include dotfiles (default false)" },
      limit: { type: "number", description: "Maximum number of files to count (default 100)" },
    },
    required: ["paths"],
  },
  async execute(args) {
    const paths = (Array.isArray(args.paths) ? args.paths : []).map(String).filter(Boolean);
    if (!paths.length) throw new Error("paths is required");

    const limit = Math.max(1, Number(args.limit) || 100);
    const ignore = (rel: string, name: string) => (args.includeHidden === true ? false : name.startsWith("."));

    const files: string[] = [];
    for (const p of paths) {
      const abs = resolvePath(p);
      const info = await stat(abs).catch(() => null);
      if (!info) continue;
      if (info.isFile()) {
        files.push(abs);
      } else if (info.isDirectory()) {
        for await (const entry of walk(abs, { ignore })) if (entry.isFile) files.push(entry.abs);
      } else if (p.includes("*")) {
        const match = makeMatcher(p);
        for await (const entry of walk(resolvePath("."), { ignore })) {
          if (entry.isFile && match(entry.rel, entry.name, false)) files.push(entry.abs);
        }
      }
    }
    if (!files.length) throw new Error(`no files matched: ${paths.join(", ")}`);

    const rows: string[] = [];
    const total = { lines: 0, words: 0, bytes: 0 };
    let skipped = 0;
    for (const abs of files.slice(0, limit)) {
      let c;
      try {
        c = await countFile(abs);
      } catch {
        c = null;
      }
      if (!c) {
        skipped++;
        continue;
      }
      total.lines += c.lines;
      total.words += c.words;
      total.bytes += c.bytes;
      rows.push(`${String(c.lines).padStart(7)} ${String(c.words).padStart(7)} ${String(c.bytes).padStart(9)}  ${relPath(abs)}`);
    }

    const width = 7 + 1 + 7 + 1 + 9;
    if (rows.length > 1) {
      rows.push(`${"-".repeat(width)}  ${rows.length} files`);
      rows.push(`${String(total.lines).padStart(7)} ${String(total.words).padStart(7)} ${String(total.bytes).padStart(9)}  total`);
    }
    if (files.length > limit) rows.push(`[truncated: showing ${limit} of ${files.length} files]`);
    if (skipped) rows.push(`[skipped ${skipped} binary or oversized files]`);
    return `   lines   words     bytes  file\n${rows.join("\n")}`;
  },
};
