import { readdir, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

// Folders that are almost never interesting and are expensive to walk.
export const DEFAULT_IGNORES = [".git", "node_modules", ".hg", ".svn"];

/** Workspace boundary for path-based tools (default: cwd at startup). */
let workspaceRoot = resolve(process.cwd());

/** Set the workspace root used for path resolution and containment (US-G04). */
export function setWorkspaceRoot(p: string): void {
  workspaceRoot = resolve(p);
}

export function getWorkspaceRoot(): string {
  return workspaceRoot;
}

/** Thrown when a resolved path lies outside {@link getWorkspaceRoot} (US-G05). */
export class WorkspacePathError extends Error {
  readonly inputPath: string;
  readonly resolvedPath: string;

  constructor(inputPath: string, resolvedPath: string) {
    const rootDisplay = toPosix(workspaceRoot);
    const resolvedDisplay = toPosix(resolvedPath);
    super(
      `path escapes workspace: "${inputPath}" resolves to "${resolvedDisplay}" outside workspace root "${rootDisplay}". ` +
        `Use a path inside the workspace.`,
    );
    this.name = "WorkspacePathError";
    this.inputPath = inputPath;
    this.resolvedPath = resolvedPath;
  }
}

function assertInsideWorkspace(abs: string, inputPath: string): void {
  const resolved = resolve(abs);
  const rel = relative(workspaceRoot, resolved);
  if (rel.startsWith("..") || (rel !== "" && isAbsolute(rel))) {
    throw new WorkspacePathError(inputPath, resolved);
  }
}

/**
 * Resolve a tool argument to an absolute path under the workspace root.
 * Rejects paths that escape the workspace after normalization (symlinks not followed).
 */
export function resolvePath(p: unknown, fallback = "."): string {
  const s = typeof p === "string" && p.trim() ? p : fallback;
  const abs = resolve(workspaceRoot, s);
  assertInsideWorkspace(abs, s);
  return abs;
}

/** Always use "/" so globs and output look the same on Windows and POSIX. */
export function toPosix(p: string): string {
  return sep === "/" ? p : p.split(sep).join("/");
}

/** Absolute path -> path relative to the workspace root, e.g. "src/tools/read.ts". */
export function relPath(abs: string): string {
  const r = toPosix(relative(workspaceRoot, abs));
  return r === "" ? "." : r;
}

export function num(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

// ---------------------------------------------------------------- globs ----

/** Turn "{a,b}/**\/*.{ts,js}" into the list of plain globs it expands to. */
function expandBraces(pattern: string): string[] {
  const open = pattern.indexOf("{");
  if (open === -1) return [pattern];
  let depth = 0;
  let close = -1;
  for (let i = open; i < pattern.length; i++) {
    if (pattern[i] === "{") depth++;
    else if (pattern[i] === "}" && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close === -1) return [pattern];
  const before = pattern.slice(0, open);
  const after = pattern.slice(close + 1);
  return pattern
    .slice(open + 1, close)
    .split(",")
    .flatMap((option) => expandBraces(before + option + after));
}

/** Compile one brace-free glob into a regex source string. Supports * ? [] ** */
function globSource(glob: string): string {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?"; // "**/" also matches zero folders: "**/*.ts" finds "a.ts"
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if (c === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end === -1) re += "\\[";
      else {
        const cls = glob.slice(i + 1, end);
        re += "[" + (cls.startsWith("!") ? "^" + cls.slice(1) : cls) + "]";
        i = end;
      }
    } else if ("\\^$.|+(){}".includes(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  return re;
}

export function globToRegExp(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, "/").replace(/^\.\//, "");
  const alternatives = expandBraces(normalized).map(globSource);
  return new RegExp(`^(?:${alternatives.join("|")})$`);
}

export type Matcher = (rel: string, name: string, isDir: boolean) => boolean;

/**
 * Build a predicate from one or more globs.
 * A glob with a slash is matched against the whole relative path ("src/**\/*.ts"),
 * a bare glob is matched against the file name ("*.ts").
 */
export function makeMatcher(patterns: string | string[]): Matcher {
  const compiled = (Array.isArray(patterns) ? patterns : [patterns])
    .map(String)
    .filter((p) => p.trim().length > 0)
    .map((p) => ({ re: globToRegExp(p), pathMode: p.replace(/\\/g, "/").includes("/") }));
  return (rel, name, isDir) =>
    compiled.some((c) => c.re.test(c.pathMode ? rel : isDir ? name + "/" : name));
}

/** Ignore callback for walk(): honours the ignore globs plus the hidden-file preference. */
export function buildIgnore(patterns: unknown, includeHidden: boolean, defaults: string[] = DEFAULT_IGNORES) {
  const list = Array.isArray(patterns) ? patterns.map(String) : defaults;
  const match = list.length ? makeMatcher(list) : null;
  return (rel: string, name: string, isDir: boolean, _isSymlink: boolean): boolean => {
    if (!includeHidden && name.startsWith(".")) return true;
    return match ? match(rel, name, isDir) : false;
  };
}

// ------------------------------------------------------------ traversal ----

export type WalkEntry = {
  abs: string;
  rel: string;
  name: string;
  depth: number; // 1 = direct child of the root
  isDir: boolean;
  isFile: boolean;
  isSymlink: boolean;
  size: number;
};

export type WalkOptions = {
  maxDepth?: number;
  ignore?: (rel: string, name: string, isDir: boolean, isSymlink: boolean) => boolean;
};

/** Depth-first, alphabetically sorted (folders first) async walk. Symlinks are not followed. */
export async function* walk(root: string, opts: WalkOptions = {}): AsyncGenerator<WalkEntry> {
  yield* walkDir(root, 0, opts);
}

async function* walkDir(dir: string, depth: number, opts: WalkOptions): AsyncGenerator<WalkEntry> {
  const maxDepth = opts.maxDepth ?? Infinity;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return; // unreadable folder: skip quietly
  }
  entries.sort((a, b) =>
    a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1,
  );
  for (const entry of entries) {
    const abs = join(dir, entry.name);
    const rel = relPath(abs);
    const isDir = entry.isDirectory();
    const isSymlink = entry.isSymbolicLink();
    if (opts.ignore?.(rel, entry.name, isDir, isSymlink)) continue;
    let size = 0;
    if (!isDir) {
      try {
        size = (await stat(abs)).size;
      } catch {}
    }
    yield { abs, rel, name: entry.name, depth: depth + 1, isDir, isFile: entry.isFile(), isSymlink, size };
    if (isDir && depth + 1 < maxDepth) yield* walkDir(abs, depth + 1, opts);
  }
}

// ------------------------------------------------------------- display ----

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
}

/** mode bits -> "drwxr-xr-x" */
export function formatMode(mode: number): string {
  const rwx = (n: number) => `${n & 4 ? "r" : "-"}${n & 2 ? "w" : "-"}${n & 1 ? "x" : "-"}`;
  const kind = (mode & 0o170000) === 0o040000 ? "d" : (mode & 0o170000) === 0o120000 ? "l" : "-";
  return kind + rwx((mode >> 6) & 7) + rwx((mode >> 3) & 7) + rwx(mode & 7);
}

export function formatDate(d: Date): string {
  return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

export function isBinary(text: string): boolean {
  return text.includes("\0");
}
