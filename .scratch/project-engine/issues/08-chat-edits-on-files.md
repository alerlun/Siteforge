# 08: Chat edits on files

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** With a project on screen, a chat message changes it. The Haiku classifier returns `EDIT_SMALL`, `EDIT_LARGE` or `NEW`. Small edits run on Haiku, large ones on Sonnet; the model gets the file tree and source files and returns file operations (per-file SEARCH/REPLACE, whole-file write, delete). Applied operations become a new version labelled with the instruction. An operation that cannot be applied fails with `edit_failed` and refunds the reservation. `NEW` starts a new project in the same chat. New estimates `projectEditSmall` and `projectEditLarge` match on server and client.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Seam-1 tests: small vs large routes to the right model; a one-file edit leaves other files byte-identical; unapplicable edit → `edit_failed` + refund; `NEW` creates a second project
- [ ] Each successful edit creates exactly one version and moves the current-version pointer
- [ ] Preview updates after the edit without a page reload
- [ ] `npm run build` passes; verified manually with a text tweak and an "add a page" request
