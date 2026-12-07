-- projects: one row per site built by the project engine
-- (spec: docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md, "Data model").
--
-- Change:
--   New table public.projects. A project is a multi-file React site; its files live in
--   project_versions (next migration), and current_version_id points at the version the
--   Chat, Editor and download show. The foreign key for current_version_id is added in
--   the next migration, once project_versions exists.
--     lead_id     the lead it was built for (business mode); null in free mode
--     session_id  the chat it was built in
--     mode        'business' (a lead's site) or 'free' (portfolio and other sites)
--     options     generator options, same shape as chat_sessions.options
--     status, sale_price  mirror generated_sites so Stats and sale tracking keep working
--
-- RLS: owners read their own projects. Every write goes through the generate-project
-- Edge Function (service role), except setting current_version_id, which goes through
-- the set_project_current_version() RPC (later migration). Clients get select only;
-- anon gets nothing.

begin;

create table if not exists public.projects (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles(id) on delete cascade,
  lead_id            uuid references public.leads(id) on delete set null,
  session_id         uuid references public.chat_sessions(id) on delete set null,
  title              text,
  mode               text not null check (mode in ('business', 'free')),
  site_type          text,
  options            jsonb check (options is null or pg_column_size(options) <= 8192),
  current_version_id uuid,
  status             text not null default 'pending',
  sale_price         numeric,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists projects_user_updated_idx
  on public.projects (user_id, updated_at desc);
create index if not exists projects_session_idx
  on public.projects (session_id);
create index if not exists projects_lead_idx
  on public.projects (lead_id);

alter table public.projects enable row level security;

drop policy if exists "projects self read" on public.projects;
create policy "projects self read" on public.projects
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.projects from anon, authenticated;
grant select on public.projects to authenticated;

commit;

-- ── Verification (read-only; run after applying) ────────────────────────────
-- select has_table_privilege('anon', 'public.projects', 'SELECT')          as anon_select, -- false
--        has_table_privilege('authenticated', 'public.projects', 'SELECT') as auth_select, -- true
--        has_table_privilege('authenticated', 'public.projects', 'INSERT') as auth_insert, -- false
--        has_table_privilege('authenticated', 'public.projects', 'UPDATE') as auth_update; -- false
-- select policyname, cmd from pg_policies where tablename = 'projects';                  -- 1 row (SELECT)
