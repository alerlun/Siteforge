-- site-assets Storage bucket: images users upload in the generator chat
-- (spec: 2026-12-05-generator-chat-upgrade-design.md, Part 3, "Storage").
--
-- Change:
--   Public bucket `site-assets`. Generated sites embed the images by their public URL, so
--   a site sent to a client keeps working without a signed URL. 3 MB per file (the
--   browser downscales to max 1920 px webp first), webp/png/jpeg only.
--   Path: <user_id>/<random uuid>.webp
--
-- Policies on storage.objects (bucket site-assets only, authenticated users only):
--   insert  only into the user's own <user_id>/ folder, and only while the user has fewer
--           than 300 files there (cap against using SiteForge as free image hosting)
--   select  own folder (needed by the Storage API to delete; public URLs need no policy)
--   delete  own folder
--   No update policy: files are never overwritten (each upload gets a new uuid name).
--   anon gets no policy: it can only read files through public URLs.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-assets', 'site-assets', true, 3145728, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Number of files a user has in site-assets. Security definer so the insert policy can
-- count without a select policy on other rows; it only ever counts the given user's folder.
create or replace function public.site_assets_file_count(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from storage.objects
  where bucket_id = 'site-assets'
    and (storage.foldername(name))[1] = p_user_id::text;
$$;

revoke all on function public.site_assets_file_count(uuid) from public, anon;
grant execute on function public.site_assets_file_count(uuid) to authenticated;

drop policy if exists "site-assets own insert" on storage.objects;
create policy "site-assets own insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'site-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.site_assets_file_count((select auth.uid())) < 300
  );

drop policy if exists "site-assets own select" on storage.objects;
create policy "site-assets own select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'site-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "site-assets own delete" on storage.objects;
create policy "site-assets own delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'site-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
