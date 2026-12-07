-- project_versions: the files of a project, one immutable row per version
-- (spec: docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md, "Data model").
--
-- Change:
--   New table public.project_versions:
--     files   jsonb map path -> file content, AI-written files only (the fixed scaffold
--             is not stored). Capped at 2 MB; a real project is far smaller.
--     label   the instruction that produced the version, or 'Original'
--   Versions are immutable: nobody updates a row. The engine (service role) writes new
--   versions after builds and edits.
--   projects.current_version_id gets its foreign key here (on delete set null).
--
-- RLS: owners read their own versions. A client may insert a version only into a
-- project it owns (restore = insert a copy of an older version's files, same pattern as
-- site_versions). No client update or delete. anon gets nothing.

begin;

create table if not exists public.project_versions (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  files      jsonb not null
             check (jsonb_typeof(files) = 'object' and pg_column_size(files) <= 2097152),
  label      text check (label is null or length(label) <= 2000),
  created_at timestamptz not null default now()
);

create index if not exists project_versions_project_created_idx
  on public.project_versions (project_id, created_at);

alter table public.projects
  drop constraint if exists projects_current_version_fk;
alter table public.projects
  add constraint projects_current_version_fk
  foreign key (current_version_id) references public.project_versions(id) on delete set null;

alter table public.project_versions enable row level security;

drop policy if exists "project_versions self read" on public.project_versions;
create policy "project_versions self read" on public.project_versions
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "project_versions self insert" on public.project_versions;
create policy "project_versions self insert" on public.project_versions
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.user_id = (select auth.uid())
    )
  );

revoke all on public.project_versions from anon, authenticated;
grant select, insert on public.project_versions to authenticated;

commit;

-- ── Verification (read-only; run after applying) ────────────────────────────
-- select has_table_privilege('anon', 'public.project_versions', 'SELECT')          as anon_select, -- false
--        has_table_privilege('authenticated', 'public.project_versions', 'INSERT') as auth_insert, -- true
--        has_table_privilege('authenticated', 'public.project_versions', 'UPDATE') as auth_update, -- false
--        has_table_privilege('authenticated', 'public.project_versions', 'DELETE') as auth_delete; -- false
-- select policyname, cmd from pg_policies where tablename = 'project_versions';                   -- 2 rows
