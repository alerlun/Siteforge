# 02: Progress for edits and rebuild retries

Status: done

Spec: `docs/superpowers/specs/2026-12-05-generator-chat-upgrade-design.md` (Part 1)

**What to build:** Chat edits of an existing site show a shorter checklist: Reading your request → Applying changes → Checking the result → Done. When a new build comes out skeletal and the server retries, the checklist shows "Fixing a hiccup — rebuilding" and restarts from Sketching the concept.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Edit mode emits `edit_read` (stream open), `edit_apply` (first token), `edit_check` (after the Claude call, while applying/saving)
- [ ] The client picks the step list from the `mode` of the first progress event
- [ ] A retry emits a `retry` step; the client shows the rebuilding state and restarts the build list
- [ ] `npm run build` passes; verified manually with an edit and (by forcing a skeletal output locally) a retry
