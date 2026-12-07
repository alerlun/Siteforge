# 04: Build progress and automatic repair

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** While a project builds, the chat shows a live checklist driven by real events: plan ready, each file written, assembling, done, with a progress bar (same look as today's build steps). If the bundler reports errors after a build or edit, the client sends them back once as a repair request; the engine rewrites only the failing files and saves a new version. If the repair also fails, the user sees a clear message with the error and a retry button instead of a blank preview.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] `step` events are emitted in order and never go backwards; the wording stays client-side (English)
- [ ] Seam-1 test: a repair request changes only the files named in the errors
- [ ] At most one automatic repair per build or edit; repair cost is reserved and settled like an edit
- [ ] Failed repair shows the error and a retry action on desktop and mobile
- [ ] `npm run build` passes; verified manually by forcing a broken file
