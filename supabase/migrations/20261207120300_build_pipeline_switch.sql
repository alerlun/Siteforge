-- Build pipeline switch: which engine a user's Chat and Editor use
-- (spec: docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md, "Pipeline switch").
--
-- Change:
--   config rows (clients cannot read config; only the RPC below exposes the result):
--     build_pipeline           'legacy' | 'project', the default for everyone
--     project_pipeline_users   JSON array of user ids that get 'project' early ('[]' to start)
--   get_build_pipeline() returns 'project' or 'legacy' for the signed-in caller, and
--   null when there is no caller. Security definer so it can read config; it reveals
--   only the caller's own pipeline.
--   With the defaults below nobody's behaviour changes.
--
-- Rollout: add a user id to project_pipeline_users, e.g.
--   update public.config set value = '["<uuid>"]' where key = 'project_pipeline_users';

begin;

insert into public.config (key, value) values
  ('build_pipeline', 'legacy'),
  ('project_pipeline_users', '[]')
on conflict (key) do nothing;

create or replace function public.get_build_pipeline()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_default text;
  v_users   jsonb;
begin
  if v_uid is null then
    return null;
  end if;

  select value into v_default from public.config where key = 'build_pipeline';
  if v_default = 'project' then
    return 'project';
  end if;

  select coalesce(value, '[]')::jsonb into v_users from public.config where key = 'project_pipeline_users';
  if v_users ? v_uid::text then
    return 'project';
  end if;

  return 'legacy';
end;
$$;

revoke execute on function public.get_build_pipeline() from public, anon;
grant execute on function public.get_build_pipeline() to authenticated;

commit;

-- ── Verification (read-only; run after applying) ────────────────────────────
-- select key, value from public.config where key in ('build_pipeline', 'project_pipeline_users');
-- select has_function_privilege('anon', 'public.get_build_pipeline()', 'EXECUTE')          as anon_exec, -- false
--        has_function_privilege('authenticated', 'public.get_build_pipeline()', 'EXECUTE') as auth_exec; -- true
