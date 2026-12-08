-- chat_messages: point a message at the project version it produced
-- (spec: docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md, "Data model").
--
-- Change:
--   Two nullable columns next to the existing site_id (legacy HTML engine):
--     project_id          -> projects(id), on delete set null
--     project_version_id  -> project_versions(id), on delete set null
--   Legacy messages keep project_id null; nothing else changes.
--
-- RLS: the existing "chat_messages self all" policy (auth.uid() = user_id) covers the new
-- columns. A client could store another user's project id in its own message, but that
-- reveals nothing: projects and project_versions are readable by their owner only.

begin;

alter table public.chat_messages
  add column if not exists project_id uuid references public.projects(id) on delete set null;
alter table public.chat_messages
  add column if not exists project_version_id uuid references public.project_versions(id) on delete set null;

create index if not exists chat_messages_project_idx
  on public.chat_messages (project_id) where project_id is not null;

commit;
