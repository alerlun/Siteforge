# 13: Rollout to everyone

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** After verifying the whole phase on allow-listed accounts, `config.build_pipeline` is set to `project` so every user gets the project engine. Legacy sites stay viewable and downloadable.

**Blocked by:** 12

**Status:** ready-for-agent

- [ ] Checklist run on an allow-listed account: free build, business build from a lead, images, chat edits, element edit, restore, download, Stats
- [ ] Flag flipped only after the user's go (production data change, done as a reviewed migration or by the user)
- [ ] A non-allow-listed account gets the project engine after the flip; a legacy site still opens and downloads
