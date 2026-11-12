#!/usr/bin/env node
/** Smoke tests for US-H1/H2 — session cap, list/resume by title and index or id. */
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

  const keptId = sessionIds[MAX_SESSIONS_PER_PROJECT];
  store2.setTitle(keptId, "newest thread title");
  const listA = store2.listSessions(workspaceA);
  assert(listA.length === MAX_SESSIONS_PER_PROJECT, "list sessions returns rows");
  const titledRow = listA.find((s) => s.id === keptId);
  assert(titledRow?.title === "newest thread title", "list shows persisted title");
  assert(
    typeof titledRow?.updatedAt === "string" && titledRow.updatedAt.length > 0,
    "list includes updatedAt",
  );

  const byIndex = store2.resumeSession(workspaceA, "1");
  assert(byIndex?.sessionId === keptId, "resume by list index 1 (most recent)");
  assert(
    byIndex?.messages[0]?.content === `thread-${MAX_SESSIONS_PER_PROJECT}`,
    "resume by index loads transcript",
  );

  const byId = store2.resumeSession(workspaceA, keptId);
  assert(byId?.sessionId === keptId, "resume by full session id");

  assert(
    store2.resumeSession(workspaceA, "999") === null,
    "resume rejects out-of-range index",
  );
  assert(
    store2.resumeSession(workspaceA, "not-a-session") === null,
    "resume rejects unknown target",
  );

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
