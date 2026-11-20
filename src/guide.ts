/**
 * Optional workspace project guide (Phase H L2).
 * {@link GUIDE_FILE_NAME} should contain repo-specific conventions only — not harness kernel
 * prose, runtime manifest facts, or tool descriptions (US-J2). See README and `nhr --help`.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const GUIDE_FILE_NAME = "GUIDE.md";
/** Byte cap for project guide (Phase H — US-H9). */
export const GUIDE_MAX_BYTES = 32 * 1024;

export const GUIDE_DELIM_START = "<!-- nhr-project-guide -->";
export const GUIDE_DELIM_END = "<!-- /nhr-project-guide -->";

export type ProjectGuideLoad = {
  /** Trimmed UTF-8 body from GUIDE.md when present (L2; wrapped by {@link assemblePrompt}). */
  body?: string;
  /** User-visible stderr message when content was truncated. */
  warning?: string;
};

export function guideFilePath(workspaceRoot: string): string {
  return join(workspaceRoot, GUIDE_FILE_NAME);
}

function truncateUtf8Bytes(buf: Buffer, maxBytes: number): string {
  if (buf.length <= maxBytes) return buf.toString("utf8");
  let end = maxBytes;
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString("utf8");
}

/** Load optional workspace `GUIDE.md` body (US-H8, US-H9). */
export function loadProjectGuide(workspaceRoot: string): ProjectGuideLoad {
  const path = guideFilePath(workspaceRoot);
  if (!existsSync(path)) return {};

  let buf: Buffer;
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return {};
    buf = readFileSync(path);
  } catch {
    return {};
  }

  const truncated = buf.length > GUIDE_MAX_BYTES;
  const text = truncateUtf8Bytes(buf, GUIDE_MAX_BYTES).trim();
  if (!text) return {};

  const warning = truncated
    ? `nhr: ${GUIDE_FILE_NAME} is ${buf.length} bytes; using the first ${GUIDE_MAX_BYTES} bytes only.`
    : undefined;

  return { body: text, warning };
}
