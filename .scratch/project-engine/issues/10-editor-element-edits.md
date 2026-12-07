# 10: Element edits in the Editor

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** In the Editor, the user clicks an element in a project's preview and describes a change. The bundler's development mode stamps each JSX element with its source location; the click sends the instruction plus that location to `generate-project`, which edits that file (as `EDIT_SMALL` unless the classifier says otherwise) and saves a new version.

**Blocked by:** 08

**Status:** ready-for-agent

- [ ] Bundler test: development mode adds source-location attributes, production mode (download) does not
- [ ] Seam-1 test: a targeted edit changes only the file named in the target
- [ ] Clicking an element highlights it and opens the change prompt, on desktop and mobile
- [ ] `npm run build` passes; verified manually
