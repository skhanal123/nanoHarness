#!/usr/bin/env node
/** Smoke tests for US-H1 — up to five saved conversations per workspace, resume, LRU eviction. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const storeModule = pathToFileURL(join(root, "dist/session/store.js")).href;
const keyModule = pathToFileURL(join(root, "dist/session/project-key.js")).href;

const { createSqliteSessionStore, SCHEMA_USER_VERSION } = await import(storeModule);
const { MAX_SESSIONS_PER_PROJECT, projectKeyFromWorkspace } = await import(keyModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const tmpDir = mkdtempSync(join(tmpdir(), "nhr-session-"));
const dbPath = join(tmpDir, "state.db");
const workspaceA = join(tmpDir, "workspace-a");
const workspaceB = join(tmpDir, "workspace-b");

try {
  const store = createSqliteSessionStore(dbPath);

  assert(
    projectKeyFromWorkspace(workspaceA) === projectKeyFromWorkspace(workspaceA),
    "project key stable",
  );
  assert(
    projectKeyFromWorkspace(workspaceA) !== projectKeyFromWorkspace(workspaceB),
    "distinct workspaces → distinct project keys",
  );

  const first = store.startNewSession(workspaceA);
  store.appendMessages(first.sessionId, [
    { role: "user", content: "remember this thread" },
  ]);
  store.close();

  const store2 = createSqliteSessionStore(dbPath);
  const resumed = store2.openActiveSession(workspaceA);
  assert(resumed.sessionId === first.sessionId, "resumes active session id");
  assert(resumed.messages.length === 1, "resumes message transcript");
  assert(
    resumed.messages[0].content === "remember this thread",
    "message payload round-trip",
  );

  const sessionIds = [first.sessionId];
  for (let i = 1; i < MAX_SESSIONS_PER_PROJECT + 1; i++) {
    const { sessionId } = store2.startNewSession(workspaceA);
    sessionIds.push(sessionId);
    store2.appendMessages(sessionId, [
      { role: "user", content: `thread-${i}` },
    ]);
  }

  const listed = store2.listSessions(workspaceA);
  assert(listed.length === MAX_SESSIONS_PER_PROJECT, "caps at five sessions");
  assert(
    !listed.some((s) => s.id === sessionIds[0]),
    "oldest session evicted on sixth create",
  );
  assert(
    listed.some((s) => s.id === sessionIds[MAX_SESSIONS_PER_PROJECT]),
    "newest session kept",
  );

  const projectB = store2.startNewSession(workspaceB);
  const listB = store2.listSessions(workspaceB);
  assert(listB.length === 1, "separate workspace has independent session cap");

  store2.maybeAutoTitle(projectB.sessionId, "  fix   the   bug  ");
  const titled = store2.listSessions(workspaceB)[0]?.title;
  assert(titled === "fix the bug", "auto-title from first user line");

  store2.setTitle(projectB.sessionId, "Custom title");
  store2.maybeAutoTitle(projectB.sessionId, "ignored");
  assert(
    store2.listSessions(workspaceB)[0]?.title === "Custom title",
    "auto-title skips when title already set",
  );

  assert(SCHEMA_USER_VERSION === 1, "documented schema version");

  store2.close();
} finally {
  try {
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Windows may hold WAL files briefly after close
  }
}

if (failures.length) {
  console.error("smoke-session-store failures:");
  for (const f of failures) console.error("  -", f);
  process.exit(1);
}
console.log("smoke-session-store: ok");
