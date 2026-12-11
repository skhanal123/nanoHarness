#!/usr/bin/env node
/**
 * Export a saved nhr REPL session from ~/.nanoharness/state.db to readable text.
 * Usage: node scripts/export-repl-session.mjs <session-id> [out.txt]
 */
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const sessionId = process.argv[2];
const outPath = process.argv[3];
if (!sessionId) {
  console.error("Usage: node scripts/export-repl-session.mjs <session-id> [out.txt]");
  process.exit(1);
}

const dbPath =
  process.platform === "win32"
    ? join(process.env.USERPROFILE ?? homedir(), ".nanoharness", "state.db")
    : join(homedir(), ".config", "nanoharness", "state.db");

const db = new DatabaseSync(dbPath);
const rows = db
  .prepare(
    "SELECT seq, payload FROM messages WHERE session_id = ? ORDER BY seq",
  )
  .all(sessionId);

const lines = [];
for (const { seq, payload } of rows) {
  let msg;
  try {
    msg = JSON.parse(payload);
  } catch {
    lines.push(`[${seq}] (invalid json)`);
    continue;
  }
  const role = msg.role ?? "?";
  if (role === "user") {
    const text =
      typeof msg.content === "string"
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content
              .filter((p) => p.type === "text")
              .map((p) => p.text)
              .join("")
          : JSON.stringify(msg.content);
    lines.push(`\n=== user [${seq}] ===\n${text}`);
    continue;
  }
  if (role === "assistant") {
    const parts = Array.isArray(msg.content) ? msg.content : [];
    for (const p of parts) {
      if (p.type === "text" && p.text) {
        lines.push(`\n=== assistant [${seq}] ===\n${p.text}`);
      }
      if (p.type === "toolCall") {
        lines.push(
          `\n--- tool-call [${seq}] ${p.name} ${JSON.stringify(p.arguments ?? {}).slice(0, 200)}`,
        );
      }
    }
    if (msg.stopReason) lines.push(`(stop: ${msg.stopReason})`);
    continue;
  }
  if (role === "toolResult") {
    const preview = String(msg.content ?? "").slice(0, 400).replace(/\r/g, "");
    lines.push(
      `\n--- tool-result [${seq}] ${msg.toolName}${msg.isError ? " ERROR" : ""} ---\n${preview}${String(msg.content ?? "").length > 400 ? "\n…" : ""}`,
    );
  }
}

const meta = db
  .prepare(
    `SELECT s.title, s.updated_at, p.workspace_root
     FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?`,
  )
  .get(sessionId);

const header = [
  `# nhr REPL export`,
  `session: ${sessionId}`,
  `workspace: ${meta?.workspace_root ?? "?"}`,
  `title: ${meta?.title ?? "?"}`,
  `updated: ${meta?.updated_at ?? "?"}`,
  "",
].join("\n");

const body = header + lines.join("\n");
if (outPath) {
  writeFileSync(outPath, body, "utf8");
  console.error(`Wrote ${outPath} (${lines.length} blocks)`);
} else {
  process.stdout.write(body);
}