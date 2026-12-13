# 08: Chat edits on files

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** With a project on screen, a chat message changes it. The Haiku classifier returns `EDIT_SMALL`, `EDIT_LARGE` or `NEW`. Small edits run on Haiku, large ones on Sonnet; the model gets the file tree and source files and returns file operations (per-file SEARCH/REPLACE, whole-file write, delete). Applied operations become a new version labelled with the instruction. An operation that cannot be applied fails with `edit_failed` and refunds the reservation. `NEW` starts a new project in the same chat. New estimates `projectEditSmall` and `projectEditLarge` match on server and client.

**Blocked by:** 03

**Status:** done

- [x] Seam-1 tests: small vs large routes to the right model; a one-file edit leaves other files byte-identical; unapplicable edit → `edit_failed` + refund; `NEW` creates a second project
- [x] Each successful edit creates exactly one version and moves the current-version pointer
- [x] Preview updates after the edit without a page reload
- [x] `npm run build` passes; verified manually with a text tweak and an "add a page" request

## Comments

**2026-12-13: implemented, waiting for deploy and a manual check.**

- Decision (user, 2026-12-13): an `edit_failed` edit charges what it actually used, at most the reservation, as generate-site does since AUDIT-APP.md L1, instead of a full refund. Other failures still refund.
- `generate-project`: a request with `projectId` and a prompt (no `repair`, `action` not `'build'`) is a chat edit. The project and its current version must be the caller's (404 otherwise). The classifier (small model, `ANTHROPIC_CLASSIFY_MODEL`, default Haiku 4.5) answers `EDIT_SMALL`, `EDIT_LARGE` or `NEW`; a failed classifier counts as `EDIT_LARGE`; `action: 'edit'` turns `NEW` into `EDIT_LARGE`. Its tokens are added to the settled total.
- Edits get every project file and return file operations: `<<<EDIT path>>>` with SEARCH/REPLACE blocks, `<<<FILE path>>>` (create or rewrite), `<<<DELETE path>>>`. Each SEARCH must match exactly once in its file; anything that cannot be applied is `edit_failed`. Written files get the image placeholder swap (the chat's images as a text list, no vision), the whole project is validated, and one version labelled with the instruction is saved and made current. `EDIT_SMALL` runs on the small model (4,000 output tokens), `EDIT_LARGE` on the main model (12,000).
- `NEW` builds a new project in the same chat (a lead's chat stays business mode).
- Estimates `editSmall` / `editLarge` in `_shared/project-estimate.json`, read by `projectEditEstimate` and the client's `estimateCredits('projectEditSmall' | 'projectEditLarge', codeChars)`.
- Seam 1: 24 tests. New: small edit on the small model changes one file, others byte-identical, one version, pointer moved; large edit on the main model adds a page; unmatched edit → `edit_failed`, nothing saved, charged 5,682 (actual use); `NEW` creates a second project in the same chat; `action: 'edit'` never becomes `NEW`; edit reservations equal the client's estimate (the test calls `src/lib/credits.js`). Only the first was red: the rest were implemented in the same step. A mutation check (routing, charging, `NEW`) made them fail as expected.
- Client: Chat keeps the project on screen (`shownProject`: id and files). With one on screen a message (after extract-brief says edit) is sent with `projectId`; a card build sends `action: 'build'`. The pre-flight uses `projectEditSmall`. The progress card shows "Changing the site"; the result goes through the same compile/repair path, so the preview updates without a reload, and the message is saved with the new version.

**2026-12-13: done.** `generate-project` deployed, PR #26 merged (620dce7), Vercel production green. Verified on siteforge.one by the user: a text tweak and an "add a page" request both worked and the preview updated without a reload.
