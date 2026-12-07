# 11: Single-file download and Stats for projects

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Download on a project gives one self-contained HTML file built by the bundler in production mode, as today's download does. Projects carry status and sale price like legacy sites, and Stats counts and lists both projects and legacy sites.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Downloaded file opens in a browser and works without SiteForge (fonts via Google Fonts as today)
- [ ] Downloaded file has no source-location attributes
- [ ] Setting status/sale price on a project shows up in Stats next to legacy sites
- [ ] `npm run build` passes; verified manually
