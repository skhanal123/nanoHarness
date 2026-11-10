import { readFile, stat } from "node:fs/promises";
import type { ToolDefinition } from "../types.ts";
import { truncateHead } from "./truncate.ts";
import { buildIgnore, isBinary, makeMatcher, num, relPath, resolvePath, walk } from "./util.ts";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const searchTool: ToolDefinition = {
  name: "search",
  description:
    "Search the contents of files with a regular expression (like `grep -rn`). " +
    "Prints matching lines as 'path:line: text'. Binary files, node_modules and .git are skipped.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Regular expression to look for, e.g. 'createTool\(|export const'" },
      path: { type: "string", description: 'File or folder to search (default ".")' },
      glob: { type: "string", description: "Only look inside files matching this glob, e.g. '*.ts' or 'src/**/*.ts'" },
      ignoreCase: { type: "boolean", description: "Case-insensitive match (default false)" },
      context: { type: "number", description: "Lines of context to print around each match (default 0)" },
      maxResults: { type: "number", description: "Stop after this many matching lines (default 100)" },
      filesOnly: { type: "boolean", description: "Only list the files that contain a match" },
      includeHidden: { type: "boolean", description: "Search dotfiles such as .env (default true)" },
    },
    required: ["pattern"],
  },
  async execute(args) {
    const patternText = String(args.pattern ?? "");
    if (!patternText) throw new Error("pattern is required");
    const re = new RegExp(patternText, args.ignoreCase === true ? "i" : "");

    const root = resolvePath(args.path);
    const limit = Math.max(1, num(args.maxResults, 100));
    const contextLines = Math.max(0, num(args.context, 0));
    const filesOnly = args.filesOnly === true;
    const ignore = buildIgnore(args.ignore, args.includeHidden !== false);
    const fileGlob = typeof args.glob === "string" && args.glob.trim() ? makeMatcher(args.glob) : null;

    const info = await stat(root).catch(() => null);
    if (!info) throw new Error(`no such path: ${relPath(root)}`);

    // a single file to search, or the whole tree
    const files: { abs: string; rel: string; size: number }[] = [];
    if (info.isFile()) {
      files.push({ abs: root, rel: relPath(root), size: info.size });
    } else {
      for await (const entry of walk(root, { ignore })) {
        if (!entry.isFile) continue;
        if (fileGlob && !fileGlob(entry.rel, entry.name, false)) continue;
        files.push({ abs: entry.abs, rel: entry.rel, size: entry.size });
      }
    }

    const out: string[] = [];
    let matches = 0;
    let hitFiles = 0;
    let scanned = 0;
    let truncated = false;

    for (const file of files) {
      if (matches >= limit) {
        truncated = true;
        break;
      }
      if (file.size > MAX_FILE_BYTES) continue;
      let text: string;
      try {
        text = await readFile(file.abs, "utf8");
      } catch {
        continue;
      }
      if (isBinary(text)) continue;
      scanned++;

      const lines = text.split(/\r?\n/);
      const hits: number[] = [];
      for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) hits.push(i);
      if (!hits.length) continue;
      hitFiles++;

      if (filesOnly) {
        out.push(file.rel);
        matches += hits.length;
        continue;
      }

      const hitSet = new Set(hits);
      const show = new Set<number>();
      for (const i of hits) {
        for (let j = Math.max(0, i - contextLines); j <= Math.min(lines.length - 1, i + contextLines); j++) show.add(j);
      }

      let previous = -2;
      for (const i of [...show].sort((a, b) => a - b)) {
        if (matches >= limit) {
          truncated = true;
          break;
        }
        if (contextLines > 0 && i > previous + 1) out.push("--");
        const hit = hitSet.has(i);
        out.push(`${file.rel}:${i + 1}${hit ? ":" : "-"} ${lines[i]}`);
        if (hit) matches++;
        previous = i;
      }
    }

    if (!out.length) return `no matches for /${patternText}/ in ${relPath(root)}`;
    const footer: string[] = [];
    if (truncated) footer.push(`[truncated: stopped after ${limit} matching lines]`);
    footer.push(`[${matches} matching line${matches === 1 ? "" : "s"} in ${hitFiles} of ${scanned} files scanned]`);
    return truncateHead(`${out.join("\n")}\n${footer.join("\n")}`);
  },
};
