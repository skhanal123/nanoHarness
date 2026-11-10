import type { ToolDefinition } from "../types.ts";
import { truncateHead } from "./truncate.ts";
import { buildIgnore, makeMatcher, num, relPath, resolvePath, walk } from "./util.ts";

export const findTool: ToolDefinition = {
  name: "find",
  description:
    "Find files or folders by name using a glob, e.g. '*.test.ts', 'index.ts', 'src/**/index.ts'. " +
    "Returns paths relative to the current folder. A glob with a slash matches the whole path, a bare glob matches the name.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Glob pattern to match file or folder names against" },
      path: { type: "string", description: 'Folder to search in (default ".")' },
      type: { type: "string", enum: ["file", "dir", "any"], description: "Only return files, only folders or both (default any)" },
      maxDepth: { type: "number", description: "How deep to walk (default: unlimited)" },
      ignore: {
        type: "array",
        items: { type: "string" },
        description: "Glob patterns to skip. Pass [] to disable the defaults (node_modules, .git, ...).",
      },
      includeHidden: { type: "boolean", description: "Include dotfiles such as .env (default true)" },
      limit: { type: "number", description: "Maximum number of results (default 200)" },
    },
    required: ["name"],
  },
  async execute(args) {
    const pattern = String(args.name ?? "").trim();
    if (!pattern) throw new Error("name is required, e.g. '*.ts'");

    const root = resolvePath(args.path);
    const kind = args.type === "file" || args.type === "dir" ? args.type : "any";
    const limit = Math.max(1, num(args.limit, 200));
    const ignore = buildIgnore(args.ignore, args.includeHidden !== false);
    const matches = makeMatcher(pattern);

    const results: string[] = [];
    let truncated = false;

    for await (const entry of walk(root, { maxDepth: num(args.maxDepth, Infinity), ignore })) {
      if (kind === "file" && !entry.isFile) continue;
      if (kind === "dir" && !entry.isDir) continue;
      if (!matches(entry.rel, entry.name, entry.isDir)) continue;
      if (results.length >= limit) {
        truncated = true;
        break;
      }
      results.push(entry.isDir ? `${entry.rel}/` : entry.rel);
    }

    if (!results.length) return `no matches for ${pattern} in ${relPath(root)}/`;
    if (truncated) results.push(`[truncated: stopped after ${limit} results]`);
    return truncateHead(results.join("\n"));
  },
};
