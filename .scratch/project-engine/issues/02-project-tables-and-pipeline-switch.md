# 02: Project tables and pipeline switch

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** The data model and the switch for the project engine. Migrations (one focused change per file, reviewed by the user before they are applied) add `projects`, `project_versions` (immutable, files as a jsonb path → content map), nullable `project_id` and `project_version_id` on `chat_messages`, a `config.project_pipeline_users` allow-list row, a security-definer `get_build_pipeline()` that returns `project` or `legacy` for the caller, and a security-definer RPC that sets a project's current version after checking ownership. RLS: owners read their own projects and versions; clients may insert a version copying files only into their own project (restore); everything else is written by the engine with the service role. The client calls `get_build_pipeline()` once at startup and keeps the result. Users not on the allow-list see no change.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Migration files written and shown to the user; applied only after review
- [ ] A signed-in user on the allow-list gets `project`, everyone else `legacy`; anon gets nothing
- [ ] A user cannot read or insert into another user's project or versions (checked with two accounts)
- [ ] The current-version RPC rejects a version from another project or another user
- [ ] Client exposes the pipeline to Chat and Editor; legacy behaviour unchanged for everyone else
- [ ] `npm run build` passes
