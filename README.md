# nanoHarness

Terminal agent CLI (`nhr`). Requires **Node.js 22+** (uses `node:sqlite` for session storage).

```bash
npm install
npm run build
nhr --help
```

Copy `.env.example` to `.env` or use the optional user env file (see `nhr --help`). Optional project instructions: copy `GUIDE.md.example` to `GUIDE.md` in your workspace root.

## Session database (interactive REPL)

Interactive `nhr` (without `-p`) **persists conversations by default**: up to **five saved threads per workspace** in a single SQLite file. Re-run `nhr` in the same workspace to resume the active conversation; use `--new-session`, `/new`, or `/resume` to switch threads.

**Opt out of disk writes:** `nhr --no-session-store` opens a RAM-only REPL (no reads or writes to `state.db`). Session slash commands such as `/sessions` and `/new` have no effect in that mode.

| Platform | Default path |
|----------|----------------|
| Windows | `%USERPROFILE%\.nanoharness\state.db` |
| macOS / Linux | `~/.config/nanoharness/state.db` |

- **Schema:** SQLite `PRAGMA user_version = 1` (tables: `projects`, `sessions`, `messages`). The canonical constant is `SCHEMA_USER_VERSION` in the session store source; `nhr` refuses to open a database with an unsupported version.
- **Backup:** Quit `nhr`, then copy `state.db` (and optional `state.db-wal` / `state.db-shm` if present while WAL mode is active).
- **Delete all local session data:** Remove the `state.db` file (and WAL sidecars). Transcripts are not written when you pass `--no-session-store`.
- **One-shot mode:** `nhr -p "…"` does not read or write this database.

### Session titles

New conversations use the placeholder title `New session` until your first message; that line becomes the title automatically (trimmed, max 72 characters). Use `/title <text>` in the REPL to rename the active conversation.

### Semver and schema upgrades

Patch and minor releases keep the same `user_version` when possible. A **breaking** session schema change will bump `user_version` and be called out in the release notes / changelog with migration or reset steps. Until migration tooling exists, back up or delete `state.db` before upgrading if the release notes say the schema changed.
