-- site_assets: one row per image uploaded in the generator chat
-- (spec: 2026-12-05-generator-chat-upgrade-design.md, Part 3, "Metadata").
--
-- Change:
--   kind 'asset'     the business's own image, placed in the site; role says where
--                    (logo, hero, gallery, team, interior, other)
--   kind 'reference' inspiration only: Claude looks at it, it is never embedded
--   session_id       the chat it belongs to. Null until the chat exists (a new chat is
--                    created by the first build) and after the chat is deleted: deleting a
--                    chat keeps the images, so a site already sent to a client keeps working.
--   storage_path     path in the site-assets bucket (<user_id>/<uuid>.webp)
--
-- RLS: owner only, for every operation. On top of the spec, insert/update also require
-- the file to be in the user's own Storage folder and the chat (if any) to be the user's
-- own, so a row can never point at someone else's file or chat.
-- anon gets no access.

begin;

create table if not exists public.site_assets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  session_id   uuid references public.chat_sessions(id) on delete set null,
  storage_path text not null,
  kind         text not null check (kind in ('asset', 'reference')),
  role         text check (role in ('logo', 'hero', 'gallery', 'team', 'interior', 'other')),
  width        int,
  height       int,
  created_at   timestamptz not null default now()
);

create index if not exists site_assets_session_created_idx
  on public.site_assets (session_id, created_at);
create index if not exists site_assets_user_idx
  on public.site_assets (user_id);

alter table public.site_assets enable row level security;

drop policy if exists "site_assets self read" on public.site_assets;
create policy "site_assets self read" on public.site_assets
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "site_assets self insert" on public.site_assets;
create policy "site_assets self insert" on public.site_assets
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and split_part(storage_path, '/', 1) = (select auth.uid())::text
    and (
      session_id is null
      or exists (
        select 1 from public.chat_sessions s
        where s.id = session_id and s.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "site_assets self update" on public.site_assets;
create policy "site_assets self update" on public.site_assets
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and split_part(storage_path, '/', 1) = (select auth.uid())::text
    and (
      session_id is null
      or exists (
        select 1 from public.chat_sessions s
        where s.id = session_id and s.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "site_assets self delete" on public.site_assets;
create policy "site_assets self delete" on public.site_assets
  for delete to authenticated
  using ((select auth.uid()) = user_id);

commit;
