-- Generator Options panel state, saved per chat (spec: 2026-12-05-generator-chat-upgrade-design.md, Part 2).
-- Shape (all optional): { business: { name, type, location, phone, address, hours },
--   styleId, brandColor, tone, sections: [], language }.
-- The existing "chat_sessions self all" policy (auth.uid() = user_id, for all) covers the
-- new column; no new policy needed.
-- The client writes this column directly, so it gets a size cap (the real payload is < 2 kB).

alter table public.chat_sessions
  add column if not exists options jsonb;

alter table public.chat_sessions
  drop constraint if exists chat_sessions_options_size;
alter table public.chat_sessions
  add constraint chat_sessions_options_size
  check (options is null or pg_column_size(options) <= 8192);
