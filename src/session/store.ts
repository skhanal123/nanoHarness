import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Message } from "../types.ts";
import { stateDbPath } from "../config/state-path.ts";
import {
  MAX_SESSIONS_PER_PROJECT,
  projectKeyFromWorkspace,
} from "./project-key.ts";

export const SCHEMA_USER_VERSION = 1;

export const DEFAULT_SESSION_TITLE = "New session";

export type SessionRow = {
  id: string;
  title: string;
  updatedAt: string;
};

export interface SessionStore {
  readonly enabled: boolean;
  projectId(workspaceRoot: string): string;
  /** Resume active session for project, or empty in-memory context if none (US-H15). */
  openActiveSession(workspaceRoot: string): {
    sessionId: string;
    messages: Message[];
  };
  /** Clear active session on disk; defer new row until `beginSession` (US-H15). */
  startNewSession(workspaceRoot: string): {
    sessionId: string;
    messages: Message[];
  };
  /** Create persisted session on first real user prompt; auto-title from line (US-H15). */
  beginSession(workspaceRoot: string, firstUserLine: string): string;
  listSessions(workspaceRoot: string): SessionRow[];
  /** Activate a saved session by 1-based list index, id (full or unique prefix), or exact title. */
  resumeSession(
    workspaceRoot: string,
    target: string,
  ): { sessionId: string; messages: Message[] } | null;
  /** Remove a saved session by list index, id (full or unique prefix), or exact title. */
  deleteSession(workspaceRoot: string, target: string): SessionRow | null;
  /** Replace on-disk messages with the in-memory transcript (e.g. after /clear). */
  replaceMessages(sessionId: string, messages: Message[]): void;
  /** Append messages written since `fromSeq` (normal turn persistence). */
  appendMessages(sessionId: string, messages: Message[]): void;
  setTitle(sessionId: string, title: string): void;
  getTitle(sessionId: string): string | null;
  maybeAutoTitle(sessionId: string, firstUserLine: string): void;
  touchSession(sessionId: string): void;
  close(): void;
}

function nowIso(): string {
  return new Date().toISOString();
}

function parseMessagePayload(raw: string): Message {
  return JSON.parse(raw) as Message;
}

function schemaVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  return row.user_version;
}

function runInTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback failure
    }
    throw e;
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec("PRAGMA journal_mode = WAL");
  const version = schemaVersion(db);
  if (version === 0) {
    db.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        workspace_root TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE messages (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (session_id, seq)
      );
      CREATE INDEX idx_sessions_project_updated ON sessions(project_id, updated_at);
    `);
    db.exec(`PRAGMA user_version = ${SCHEMA_USER_VERSION}`);
  } else if (version !== SCHEMA_USER_VERSION) {
    throw new Error(
      `nhr: unsupported session database schema version ${version} (expected ${SCHEMA_USER_VERSION}).`,
    );
  }
}

function ensureProject(
  db: DatabaseSync,
  workspaceRoot: string,
): { id: string } {
  const id = projectKeyFromWorkspace(workspaceRoot);
  const ts = nowIso();
  db.prepare(
    `INSERT INTO projects (id, workspace_root, created_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       workspace_root = excluded.workspace_root,
       updated_at = excluded.updated_at`,
  ).run(id, workspaceRoot, ts, ts);
  return { id };
}

function loadMessages(db: DatabaseSync, sessionId: string): Message[] {
  const rows = db
    .prepare(
      `SELECT payload FROM messages WHERE session_id = ? ORDER BY seq ASC`,
    )
    .all(sessionId) as { payload: string }[];
  return rows.map((r) => parseMessagePayload(r.payload));
}

function messageCount(db: DatabaseSync, sessionId: string): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM messages WHERE session_id = ?`)
    .get(sessionId) as { c: number };
  return row.c;
}

function evictOldestSessionIfNeeded(db: DatabaseSync, projectId: string): void {
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM sessions WHERE project_id = ?`)
    .get(projectId) as { c: number };
  if (row.c < MAX_SESSIONS_PER_PROJECT) return;

  const oldest = db
    .prepare(
      `SELECT id FROM sessions WHERE project_id = ?
       ORDER BY updated_at ASC LIMIT 1`,
    )
    .get(projectId) as { id: string } | undefined;
  if (!oldest) return;
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(oldest.id);
}

function deactivateProjectSessions(db: DatabaseSync, projectId: string): void {
  db.prepare(
    `UPDATE sessions SET is_active = 0 WHERE project_id = ?`,
  ).run(projectId);
}

function sessionRowsForProject(
  db: DatabaseSync,
  projectId: string,
): SessionRow[] {
  return db
    .prepare(
      `SELECT id, title, updated_at AS updatedAt FROM sessions
       WHERE project_id = ? ORDER BY updated_at DESC`,
    )
    .all(projectId) as SessionRow[];
}

function resolveSessionId(
  rows: SessionRow[],
  target: string,
): string | undefined {
  const t = target.trim();
  if (!t) return undefined;
  if (/^\d+$/.test(t)) {
    const idx = Number.parseInt(t, 10);
    if (idx < 1 || idx > rows.length) return undefined;
    return rows[idx - 1]!.id;
  }
  const exact = rows.find((r) => r.id === t);
  if (exact) return exact.id;
  const lowered = t.toLowerCase();
  const prefixMatches = rows.filter((r) =>
    r.id.toLowerCase().startsWith(lowered),
  );
  if (prefixMatches.length === 1) return prefixMatches[0]!.id;
  const titleMatches = rows.filter((r) => r.title.toLowerCase() === lowered);
  if (titleMatches.length === 1) return titleMatches[0]!.id;
  return undefined;
}

function createSessionRecord(
  db: DatabaseSync,
  projectId: string,
  active: boolean,
): string {
  evictOldestSessionIfNeeded(db, projectId);
  const id = randomUUID();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO sessions (id, project_id, title, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, projectId, DEFAULT_SESSION_TITLE, active ? 1 : 0, ts, ts);
  return id;
}

export function createSqliteSessionStore(dbPath = stateDbPath()): SessionStore {
  const db = new DatabaseSync(dbPath);
  initSchema(db);

  const getActiveSession = (projectId: string): { id: string } | undefined =>
    db
      .prepare(
        `SELECT id FROM sessions WHERE project_id = ? AND is_active = 1 LIMIT 1`,
      )
      .get(projectId) as { id: string } | undefined;

  const store: SessionStore = {
    enabled: true,

    projectId(workspaceRoot: string): string {
      return projectKeyFromWorkspace(workspaceRoot);
    },

    openActiveSession(workspaceRoot: string) {
      const { id: projectId } = ensureProject(db, workspaceRoot);
      const sessionId = getActiveSession(projectId)?.id;
      if (!sessionId) {
        return { sessionId: "", messages: [] };
      }
      db.prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`).run(
        nowIso(),
        sessionId,
      );
      return { sessionId, messages: loadMessages(db, sessionId) };
    },

    startNewSession(workspaceRoot: string) {
      const { id: projectId } = ensureProject(db, workspaceRoot);
      deactivateProjectSessions(db, projectId);
      return { sessionId: "", messages: [] };
    },

    beginSession(workspaceRoot: string, firstUserLine: string) {
      const { id: projectId } = ensureProject(db, workspaceRoot);
      deactivateProjectSessions(db, projectId);
      const sessionId = createSessionRecord(db, projectId, true);
      store.maybeAutoTitle(sessionId, firstUserLine);
      return sessionId;
    },

    listSessions(workspaceRoot: string) {
      const projectId = projectKeyFromWorkspace(workspaceRoot);
      return sessionRowsForProject(db, projectId);
    },

    resumeSession(workspaceRoot: string, target: string) {
      const { id: projectId } = ensureProject(db, workspaceRoot);
      const rows = sessionRowsForProject(db, projectId);
      const sessionId = resolveSessionId(rows, target);
      if (!sessionId) return null;
      deactivateProjectSessions(db, projectId);
      db.prepare(
        `UPDATE sessions SET is_active = 1, updated_at = ? WHERE id = ?`,
      ).run(nowIso(), sessionId);
      return { sessionId, messages: loadMessages(db, sessionId) };
    },

    deleteSession(workspaceRoot: string, target: string) {
      const { id: projectId } = ensureProject(db, workspaceRoot);
      const rows = sessionRowsForProject(db, projectId);
      const sessionId = resolveSessionId(rows, target);
      if (!sessionId) return null;
      const row = rows.find((r) => r.id === sessionId)!;
      db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
      return row;
    },

    replaceMessages(sessionId: string, messages: Message[]) {
      runInTransaction(db, () => {
        db.prepare(`DELETE FROM messages WHERE session_id = ?`).run(sessionId);
        const insert = db.prepare(
          `INSERT INTO messages (session_id, seq, payload) VALUES (?, ?, ?)`,
        );
        messages.forEach((m, i) => {
          insert.run(sessionId, i, JSON.stringify(m));
        });
        db.prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`).run(
          nowIso(),
          sessionId,
        );
      });
    },

    appendMessages(sessionId: string, messages: Message[]) {
      if (messages.length === 0) return;
      const startSeq = messageCount(db, sessionId);
      runInTransaction(db, () => {
        const insert = db.prepare(
          `INSERT INTO messages (session_id, seq, payload) VALUES (?, ?, ?)`,
        );
        messages.forEach((m, i) => {
          insert.run(sessionId, startSeq + i, JSON.stringify(m));
        });
        db.prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`).run(
          nowIso(),
          sessionId,
        );
      });
    },

    setTitle(sessionId: string, title: string) {
      const trimmed = title.trim();
      if (!trimmed) return;
      db.prepare(`UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?`).run(
        trimmed.slice(0, 72),
        nowIso(),
        sessionId,
      );
    },

    getTitle(sessionId: string) {
      const row = db
        .prepare(`SELECT title FROM sessions WHERE id = ?`)
        .get(sessionId) as { title: string } | undefined;
      return row?.title ?? null;
    },

    maybeAutoTitle(sessionId: string, firstUserLine: string) {
      const row = db
        .prepare(`SELECT title FROM sessions WHERE id = ?`)
        .get(sessionId) as { title: string } | undefined;
      if (!row || row.title !== DEFAULT_SESSION_TITLE) return;
      const collapsed = firstUserLine.trim().replace(/\s+/g, " ");
      if (!collapsed) return;
      const title =
        collapsed.length > 72 ? `${collapsed.slice(0, 71)}…` : collapsed;
      store.setTitle(sessionId, title);
    },

    touchSession(sessionId: string) {
      db.prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`).run(
        nowIso(),
        sessionId,
      );
    },

    close() {
      db.close();
    },
  };

  return store;
}

/** RAM-only REPL — no disk writes (US-H7, opt-out via `--no-session-store` / US-H13). */
export function createNoopSessionStore(): SessionStore {
  return {
    enabled: false,
    projectId: (workspaceRoot) => projectKeyFromWorkspace(workspaceRoot),
    openActiveSession() {
      return { sessionId: "", messages: [] };
    },
    startNewSession() {
      return { sessionId: "", messages: [] };
    },
    beginSession: () => "",
    listSessions: () => [],
    resumeSession: () => null,
    deleteSession: () => null,
    replaceMessages: () => {},
    appendMessages: () => {},
    setTitle: () => {},
    getTitle: () => null,
    maybeAutoTitle: () => {},
    touchSession: () => {},
    close: () => {},
  };
}
