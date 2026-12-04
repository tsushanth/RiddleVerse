-- Content packs: which pack a puzzle came from, so starts and finishes of new content can be compared with the old (ADDITIVE ONLY, idempotent).
-- NOT applied by anyone yet. Safe to apply after or before the backend change: the ingest route drops the key (and keeps the batch) when the
-- column does not exist yet.
--
--   puzzle_events.content_pack_id  text, set only on start / complete / fail / abandon rows of puzzles served from assets/packs
--                                  (for example starter10_en, riddles_fr_w1, ladders_en_w1; 'riddles_v1' = a riddle from the original bank
--                                  served while the content_packs flag is ON). A fixed id from the app's assets: never a user id, never free text.
--   Rows of every other puzzle keep it null and are read as 'untagged' (the control group).
--
-- Everything the views return is a count. They are read-only, service role only (same posture as puzzle_events), and leave out
-- Firebase Test Lab traffic. Rollback: 20261130120000_puzzle_events_content_pack.rollback.sql

alter table public.puzzle_events add column if not exists content_pack_id text;

create index if not exists puzzle_events_content_pack_idx
  on public.puzzle_events (content_pack_id, ts)
  where content_pack_id is not null;

-- Starts, finishes and skips per day, pack, puzzle type and difficulty. finish_rate_pct = completes / starts.
create or replace view public.content_pack_outcomes with (security_invoker = true) as
select
  (e.ts at time zone 'UTC')::date                                   as day,
  coalesce(e.content_pack_id, 'untagged')                           as content_pack_id,
  e.puzzle_type,
  coalesce(e.difficulty, 'none')                                    as difficulty,
  count(*) filter (where e.event_type = 'start')                    as starts,
  count(*) filter (where e.event_type = 'complete')                 as completes,
  count(*) filter (where e.event_type = 'fail')                     as fails,
  count(*) filter (where e.event_type = 'abandon')                  as abandons,
  count(distinct e.install_id) filter (where e.event_type = 'start')    as starting_installs,
  count(distinct e.install_id) filter (where e.event_type = 'complete') as completing_installs,
  round(100.0 * count(*) filter (where e.event_type = 'complete') / nullif(count(*) filter (where e.event_type = 'start'), 0), 1) as finish_rate_pct
from public.puzzle_events e
where e.event_type in ('start', 'complete', 'fail', 'abandon')
  and e.platform = 'android'
  and coalesce(e.traffic, 'other') <> 'testlab'
group by 1, 2, 3, 4;

-- Reach: of the installs that started any puzzle on a day, how many started a puzzle from a NEW pack (anything except the control tag 'riddles_v1').
create or replace view public.content_pack_reach_daily with (security_invoker = true) as
select
  (e.ts at time zone 'UTC')::date                                                                                       as day,
  count(distinct e.install_id)                                                                                           as installs_any_start,
  count(distinct e.install_id) filter (where e.content_pack_id is not null and e.content_pack_id <> 'riddles_v1')       as installs_new_pack_start,
  count(distinct e.install_id) filter (where e.event_type = 'complete' and e.content_pack_id is not null and e.content_pack_id <> 'riddles_v1') as installs_new_pack_complete
from public.puzzle_events e
where e.event_type in ('start', 'complete')
  and e.platform = 'android'
  and e.puzzle_type <> 'app'
  and coalesce(e.traffic, 'other') <> 'testlab'
group by 1;

-- Return: installs by the day of their first new-pack start, and how many played any puzzle again the next day and within 7 days.
create or replace view public.content_pack_return_by_cohort with (security_invoker = true) as
with first_pack as (
  select e.install_id, min((e.ts at time zone 'UTC')::date) as cohort_day
  from public.puzzle_events e
  where e.event_type = 'start' and e.content_pack_id is not null and e.content_pack_id <> 'riddles_v1'
    and e.platform = 'android' and coalesce(e.traffic, 'other') <> 'testlab'
  group by e.install_id
), activity as (
  select distinct e.install_id, (e.ts at time zone 'UTC')::date as d
  from public.puzzle_events e
  where e.event_type in ('start', 'complete', 'app_open') and e.platform = 'android'
)
select
  f.cohort_day,
  count(distinct f.install_id)                                                                         as installs,
  count(distinct f.install_id) filter (where a.d = f.cohort_day + 1)                                   as returned_d1,
  count(distinct f.install_id) filter (where a.d between f.cohort_day + 1 and f.cohort_day + 7)        as returned_within_7d
from first_pack f
left join activity a on a.install_id = f.install_id and a.d > f.cohort_day
group by f.cohort_day;

revoke all on public.content_pack_outcomes         from public, anon, authenticated;
revoke all on public.content_pack_reach_daily      from public, anon, authenticated;
revoke all on public.content_pack_return_by_cohort from public, anon, authenticated;
