# 04: Build progress and automatic repair

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** While a project builds, the chat shows a live checklist driven by real events: plan ready, each file written, assembling, done, with a progress bar (same look as today's build steps). If the bundler reports errors after a build or edit, the client sends them back once as a repair request; the engine rewrites only the failing files and saves a new version. If the repair also fails, the user sees a clear message with the error and a retry button instead of a blank preview.

**Blocked by:** 03

**Status:** ready-for-agent

- [x] `step` events are emitted in order and never go backwards; the wording stays client-side (English)
- [x] Seam-1 test: a repair request changes only the files named in the errors
- [x] At most one automatic repair per build or edit; repair cost is reserved and settled like an edit
- [ ] Failed repair shows the error and a retry action on desktop and mobile
- [ ] `npm run build` passes; verified manually by forcing a broken file

## Comments

**2026-12-08: implemented, waiting for deploy and a manual check.**

- Server: `generate-project` accepts `{ projectId, repair: { errors } }`. It loads the caller's project (404 otherwise), rewrites only the files the errors name (other files in the model's answer are ignored), validates, saves a new version labelled "Repair" and makes it current. Reserved as `edit` from `_shared/project-estimate.json` (`repair`: all source characters / 3 + 2,000 input, 8,000 output) and settled to the real usage. `prompt` is now optional when `repair` is set (schema refine).
- The handler was restructured around a `Job` (estimate, ledger action, `run`), so build and repair share reserve, stream, settle and refund.
- Seam 1: 10 tests (2 new: repair changes only the named files and settles like an edit; another user's project answers 404 before any AI call). The repair tests were written first and failed before the handler change.
- Client (`Chat.jsx`): `ProjectProgress` checklist (plan, every planned file ticked as its group finishes, assembling, checking in the browser, fixing). Stages only move forward (`projectProgressReducer`); the bar follows the server's percentage. After a build the client compiles; on errors it sends one repair automatically. If that also fails, or there are not enough credits, a card shows the first errors and a "Try to fix it" button (same thread area on desktop and mobile). Reopening a chat shows the project's current version (not the message's), so a repair or restore is what you see.
