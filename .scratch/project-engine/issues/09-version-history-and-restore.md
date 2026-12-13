# 09: Version history and restore

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Chat and Editor show a project's versions (label and time, newest first). Restoring a version creates a new version with the old files ("Restored: <label>") and makes it current; nothing is deleted. History survives reloads and other devices.

**Blocked by:** 08

**Status:** ready-for-agent

- [ ] Version list shows every AI change with its label
- [ ] Restore creates a new version and the preview shows the restored site
- [x] A user cannot restore another user's version (RLS/RPC checked)
- [ ] `npm run build` passes; verified manually across a reload

## Comments

**2026-12-13: implemented, waiting for merge and a manual check.**

- No migration: the `project_versions` insert policy (own rows into own projects) and `set_project_current_version()` (ticket 02) already cover restore.
- `src/lib/projectVersions.js`: `listProjectVersions` (id, label, time, newest first, no files) and `restoreProjectVersion` (reads the old version, inserts a copy labelled `Restored: <label>`, makes it current through the RPC, returns it). Nothing is deleted.
- New seam (agreed with the user): Vitest on that module against an in-memory Supabase. 2 tests: restore adds a version with the old files, label and pointer, and keeps the others; the list shows every version newest first, restores included (green at once, written in the same step).
- RLS/RPC checked against production in a transaction that was rolled back (agreed with the user): a stranger gets `not_found` from the RPC, an RLS violation on insert and 0 rows on read; the owner (control) can insert, call the RPC and read. Afterwards the project still had 1 version and the same current version.
- Chat: the preview header has a History button (only with a project on screen) listing versions with time; the current one is marked, the others have Restore. Restore is free (no AI), bundles the restored files into the preview and adds a chat note pointing at the new version, so a reload shows it (session load follows `projects.current_version_id`). Chat tracks `versionId` of the project on screen.
- Editor: there is no project Editor yet (the Editor opens legacy sites only); its history comes with ticket 10.
