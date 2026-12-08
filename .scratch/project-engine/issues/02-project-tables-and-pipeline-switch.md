# 02: Project tables and pipeline switch

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** The data model and the switch for the project engine. Migrations (one focused change per file, reviewed by the user before they are applied) add `projects`, `project_versions` (immutable, files as a jsonb path → content map), nullable `project_id` and `project_version_id` on `chat_messages`, a `config.project_pipeline_users` allow-list row, a security-definer `get_build_pipeline()` that returns `project` or `legacy` for the caller, and a security-definer RPC that sets a project's current version after checking ownership. RLS: owners read their own projects and versions; clients may insert a version copying files only into their own project (restore); everything else is written by the engine with the service role. The client calls `get_build_pipeline()` once at startup and keeps the result. Users not on the allow-list see no change.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent (implemented, branch project-engine-02-tables, not merged)

- [x] Migration files written and shown to the user; applied only after review
- [x] A signed-in user on the allow-list gets `project`, everyone else `legacy`; anon gets nothing
- [x] A user cannot read or insert into another user's project or versions (checked with two accounts)
- [x] The current-version RPC rejects a version from another project or another user
- [x] Client exposes the pipeline to Chat and Editor; legacy behaviour unchanged for everyone else
- [x] `npm run build` passes

## Comments

**2026-12-07: done, applied to production.**

Five migrations (`supabase/migrations/20261207120000`–`20261207120400`), reviewed by the user and applied with `supabase db push` (the CLI is now linked to the project). Read-only checks after applying: anon has no access to the tables or RPCs; authenticated has select on `projects`, select + insert on `project_versions`, no update/delete; config defaults `build_pipeline = legacy`, `project_pipeline_users = []`, so nobody's behaviour changed.

Two-user test (one `DO` block ending in `RAISE EXCEPTION`, so everything was rolled back; verified afterwards: 0 projects, 0 versions, allow-list `[]`):

| check | result |
|---|---|
| A on the allow-list → `get_build_pipeline()` | `project` |
| B not on the list | `legacy` |
| anon calls `get_build_pipeline()` | permission denied |
| A / B see only their own project and versions | 1 each |
| A inserts a version into B's project (as A, and spoofing B's user_id) | denied |
| A inserts a version into own project (restore) | ok |
| A updates a project directly | denied |
| `set_project_current_version` with B's version or B's project | `not_found` |
| `set_project_current_version` own project + own version | ok |
| anon reads projects | denied |

Client: `AuthProvider` reads `get_build_pipeline()` once per signed-in user and exposes it as `useAuth().pipeline` (`'project' | 'legacy'`, null while unknown; errors fall back to `legacy`). Chat and Editor start using it in ticket 03. No DB seam tests (not an agreed seam); the RLS test script is in the session scratchpad, not the repo.
