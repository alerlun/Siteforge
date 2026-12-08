# 07: Uploaded images in projects

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Images uploaded in the chat (logo, hero, gallery and others, plus inspiration images) are used by project builds and edits exactly as by the HTML engine today: Claude sees the 512 px variants and writes `{{IMG:key}}` placeholders, and the engine swaps them for public URLs in the saved files. Limits stay as today in phase 1 (8 own, 3 inspiration). Image tokens are included in the reservation.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Seam-1 test: placeholders in written files are replaced by the asset URLs; only the caller's own assets are used
- [ ] Credit estimate includes image tokens on server and client alike
- [ ] A build with an uploaded logo and hero shows them in the preview
- [ ] `npm run build` passes; verified manually
