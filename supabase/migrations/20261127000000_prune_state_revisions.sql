-- Keep jarvis_state_revisions bounded.
--
-- The jarvis_state_snapshots_revision trigger copies the whole snapshot payload
-- into jarvis_state_revisions on every insert/update and never deleted any, so
-- frequent saves (workforce cycles every 15 min) grew it to ~686 MB.
-- This keeps the newest 20 revisions per workspace + state_key and trims older
-- ones automatically. Current state (jarvis_state_snapshots) is not touched.

create index if not exists jarvis_state_revisions_key_recorded_idx
  on public.jarvis_state_revisions (workspace_id, state_key, recorded_at desc);

-- One-time cleanup of the backlog.
delete from public.jarvis_state_revisions r
using (
  select id,
         row_number() over (partition by workspace_id, state_key order by recorded_at desc) as rn
  from public.jarvis_state_revisions
) ranked
where r.id = ranked.id
  and ranked.rn > 20;

-- From now on: after each new revision, drop anything beyond the newest 20 for that key.
create or replace function public.jarvis_prune_state_revisions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.jarvis_state_revisions r
  where r.workspace_id = new.workspace_id
    and r.state_key = new.state_key
    and r.id not in (
      select id
      from public.jarvis_state_revisions
      where workspace_id = new.workspace_id
        and state_key = new.state_key
      order by recorded_at desc
      limit 20
    );
  return null;
end;
$$;

drop trigger if exists jarvis_state_revisions_prune on public.jarvis_state_revisions;
create trigger jarvis_state_revisions_prune
  after insert on public.jarvis_state_revisions
  for each row execute function public.jarvis_prune_state_revisions();
