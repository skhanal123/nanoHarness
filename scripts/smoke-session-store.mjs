#!/usr/bin/env node
/** Smoke tests for US-H1/H2/H5/H12/H13/H15 — session cap, list/resume, titles, lazy create. */
import { mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const storeModule = pathToFileURL(join(root, "dist/session/store.js")).href;
const keyModule = pathToFileURL(join(root, "dist/session/project-key.js")).href;

const {
  createSqliteSessionStore,
  createNoopSessionStore,
  SCHEMA_USER_VERSION,
} = await import(storeModule);
const { MAX_SESSIONS_PER_PROJECT, projectKeyFromWorkspace } = await import(keyModule);

const failures = [];

function assert(condition, label) {
  if (!condition) failures.push(label);
}

const tmpDir = mkdtempSync(join(tmpdir(), "nhr-session-"));
const dbPath = join(tmpDir, "state.db");
const workspaceA = join(tmpDir, "workspace-a");
const workspaceB = join(tmpDir, "workspace-b");

const cli = join(root, "dist/cli.js");
const help = spawnSync(process.execPath, [cli, "--help"], {
  encoding: "utf8",
  env: { ...process.env, NO_COLOR: "1" },
});
assert(help.status === 0, "--help exits 0");
assert(
  help.stdout.includes("--no-session-store"),
  "help documents --no-session-store",
);
assert(
  help.stdout.includes("--delete-session"),
  "help documents --delete-session",
);
assert(
  help.stdout.includes("persist by default") ||
    help.stdout.includes("persistence is on by default"),
  "help states interactive persistence is default",
);

const noop = createNoopSessionStore();
assert(!noop.enabled, "noop store reports disabled");
const noopSession = noop.openActiveSession(workspaceA);
assert(noopSession.sessionId === "", "noop store has empty session id");
noop.appendMessages("ignored", [{ role: "user", content: "secret" }]);
noop.close();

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

  const lazyDb = join(tmpDir, "lazy.db");
  const lazy = createSqliteSessionStore(lazyDb);
  const emptyOpen = lazy.openActiveSession(workspaceA);
  assert(emptyOpen.sessionId === "", "openActiveSession does not create session row");
  assert(
    lazy.listSessions(workspaceA).length === 0,
    "no session rows after open with no active session",
  );
  lazy.startNewSession(workspaceA);
  assert(
    lazy.listSessions(workspaceA).length === 0,
    "startNewSession does not insert row before first prompt",
  );
  const lazyId = lazy.beginSession(workspaceA, "first real prompt");
  assert(lazy.listSessions(workspaceA).length === 1, "beginSession inserts on first prompt");
  assert(
    lazy.getTitle(lazyId) === "first real prompt",
    "beginSession auto-titles from first line",
  );
  lazy.close();

  const activeDb = join(tmpDir, "active.db");
  const activeStore = createSqliteSessionStore(activeDb);
  const olderId = activeStore.beginSession(workspaceA, "older");
  activeStore.appendMessages(olderId, [{ role: "user", content: "older" }]);
  const newerId = activeStore.beginSession(workspaceA, "newer");
  activeStore.appendMessages(newerId, [{ role: "user", content: "newer" }]);
  activeStore.close();
  const activeStore2 = createSqliteSessionStore(activeDb);
  const activeOpen = activeStore2.openActiveSession(workspaceA);
  assert(
    activeOpen.sessionId === newerId,
    "openActiveSession resumes is_active session",
  );
  assert(activeOpen.messages[0]?.content === "newer", "active session transcript");
  activeStore2.close();

  const firstId = store.beginSession(workspaceA, "remember this thread");
  store.appendMessages(firstId, [
    { role: "user", content: "remember this thread" },
  ]);
  store.close();

  const store2 = createSqliteSessionStore(dbPath);
  const resumed = store2.openActiveSession(workspaceA);
  assert(resumed.sessionId === firstId, "resumes active session id");
  assert(resumed.messages.length === 1, "resumes message transcript");
  assert(
    resumed.messages[0].content === "remember this thread",
    "message payload round-trip",
  );

  const sessionIds = [firstId];
  for (let i = 1; i < MAX_SESSIONS_PER_PROJECT + 1; i++) {
    const sessionId = store2.beginSession(workspaceA, `thread-${i}`);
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

  const projectBId = store2.beginSession(workspaceB, "  fix   the   bug  ");
  const listB = store2.listSessions(workspaceB);
  assert(listB.length === 1, "separate workspace has independent session cap");

  const titled = store2.listSessions(workspaceB)[0]?.title;
  assert(titled === "fix the bug", "auto-title from first user line");

  store2.setTitle(projectBId, "Custom title");
  store2.maybeAutoTitle(projectBId, "ignored");
  assert(
    store2.listSessions(workspaceB)[0]?.title === "Custom title",
    "auto-title skips when title already set",
  );

  assert(SCHEMA_USER_VERSION === 1, "documented schema version");

  const keptId = sessionIds[MAX_SESSIONS_PER_PROJECT];
  store2.setTitle(keptId, "newest thread title");
  assert(
    store2.getTitle(keptId) === "newest thread title",
    "getTitle returns stored session title",
  );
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

  const deleteTargetId = store2.beginSession(workspaceA, "delete me");
  store2.appendMessages(deleteTargetId, [
    { role: "user", content: "delete me" },
  ]);
  store2.setTitle(deleteTargetId, "Marked for deletion");
  const deleted = store2.deleteSession(workspaceA, "Marked for deletion");
  assert(deleted?.id === deleteTargetId, "delete by exact title");
  assert(
    !store2.listSessions(workspaceA).some((s) => s.id === deleteTargetId),
    "deleted session removed from list",
  );

  const byIndexId = store2.beginSession(workspaceA, "index delete");
  const listBeforeDelete = store2.listSessions(workspaceA);
  const deletedByIndex = store2.deleteSession(workspaceA, "1");
  assert(
    deletedByIndex?.id === listBeforeDelete[0]?.id,
    "delete by list index 1 (most recent)",
  );

  const forIdDelete = store2.beginSession(workspaceA, "id delete target");
  const deletedById = store2.deleteSession(workspaceA, forIdDelete);
  assert(deletedById?.id === forIdDelete, "delete by full session id");
  assert(
    !store2.listSessions(workspaceA).some((s) => s.id === forIdDelete),
    "delete by id removes row",
  );

  assert(
    store2.deleteSession(workspaceA, "no-such-session") === null,
    "delete rejects unknown target",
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
