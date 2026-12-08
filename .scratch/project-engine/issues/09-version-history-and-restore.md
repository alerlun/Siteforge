# 09: Version history and restore

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Chat and Editor show a project's versions (label and time, newest first). Restoring a version creates a new version with the old files ("Restored: <label>") and makes it current; nothing is deleted. History survives reloads and other devices.

**Blocked by:** 08

**Status:** ready-for-agent

- [ ] Version list shows every AI change with its label
- [ ] Restore creates a new version and the preview shows the restored site
- [ ] A user cannot restore another user's version (RLS/RPC checked)
- [ ] `npm run build` passes; verified manually across a reload
