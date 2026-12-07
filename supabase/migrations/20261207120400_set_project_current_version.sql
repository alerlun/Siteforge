-- set_project_current_version(): switch which version of a project is current
-- (spec: docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md, "Data model", restore).
--
-- Change:
--   Clients cannot update projects directly. Restore inserts a copy of an older version
--   (allowed by project_versions RLS), then calls this RPC to make it current.
--   The RPC checks that the caller owns the project and that the version belongs to that
--   project and that caller; otherwise it raises 'not_found' (same error either way, so
--   it does not reveal whether someone else's project exists). Also bumps updated_at.

begin;

create or replace function public.set_project_current_version(p_project_id uuid, p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.projects p
      join public.project_versions v on v.project_id = p.id
     where p.id = p_project_id
       and p.user_id = v_uid
       and v.id = p_version_id
       and v.user_id = v_uid
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  update public.projects
     set current_version_id = p_version_id,
         updated_at = now()
   where id = p_project_id;
end;
$$;

revoke execute on function public.set_project_current_version(uuid, uuid) from public, anon;
grant execute on function public.set_project_current_version(uuid, uuid) to authenticated;

commit;

-- ── Verification (read-only; run after applying) ────────────────────────────
-- select has_function_privilege('anon', 'public.set_project_current_version(uuid, uuid)', 'EXECUTE')          as anon_exec, -- false
--        has_function_privilege('authenticated', 'public.set_project_current_version(uuid, uuid)', 'EXECUTE') as auth_exec; -- true
