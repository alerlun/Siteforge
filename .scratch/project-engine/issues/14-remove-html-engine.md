# 14: Remove the HTML engine

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** With everyone on the project engine and no problems reported, remove `generate-site`, `edit-element` and the HTML-engine paths in the Chat and Editor UI. Legacy sites keep their read-only view and download. The `legacy` pipeline value and the allow-list are removed or left inert.

**Blocked by:** 13

**Status:** ready-for-agent

- [ ] User gives an explicit go before any function or file is deleted (project rule)
- [ ] Deleted functions are also removed from Supabase (`supabase functions delete`) and from `config.toml` if listed
- [ ] Legacy sites still open and download
- [ ] `npm run build` passes; verified manually
