-- Before/after readout for the "winnable first impressions" change (VIEWS ONLY, additive, idempotent).
-- NOT applied by anyone. No new table or column: the change writes `winnable` rows into public.puzzle_events, which already has
-- every column used here (event_type, puzzle_type, channel, funnel_step, traffic) and no check constraint on event_type.
-- Apply it any time after the backend that accepts event_type 'winnable' is deployed; before that the views are simply empty.
-- Rollback: 20261129133000_winnable_first_readout.rollback.sql
--
-- Event model (anonymous, keyed by the client-generated install_id, no user id, no free text). event_type = 'winnable':
--   channel arm_on / arm_off           puzzle_type 'app'   once per install, while a rollout runs: which group the install is in
--   channel daily_easy / daily_medium  puzzle_type = game   the level the daily was served at (once per install and day)
--   channel newrow_on / newrow_off     puzzle_type = game that led the New row for an early player (once per install)
--   channel sug_measured / sug_legacy  puzzle_type = first suggested game (once per install)
--   channel sug_tap_measured / sug_tap_legacy  puzzle_type = game tapped from the suggestions (every tap)
-- Everything else comes from the existing events: funnel step first_open (new installs only), start / complete, app_open, daily_solved.
--
-- Outcomes are measured from the install's anchor moment, not from install date, so installs that updated into the build (the
-- bulk of the volume) count too: anchor = the arm event (the group was assigned when Home first showed), or first_open for new installs
-- that predate the rollout. started_24h / completed_24h = a puzzle start / complete within 24 h of the anchor; back_next_day = an
-- app_open on the UTC date after the anchor's UTC date.

create or replace view public.winnable_first_by_install with (security_invoker = true) as
with e as (
  select install_id, event_type, funnel_step, channel, puzzle_type, coalesce(event_ts, ts) as at
  from public.puzzle_events
  where platform = 'android' and length(install_id) = 36 and coalesce(traffic, '') <> 'testlab'
), a as (
  select install_id,
    (array_agg(channel order by at) filter (where event_type = 'winnable' and channel in ('arm_on', 'arm_off')))[1] as arm,
    min(at) filter (where event_type = 'winnable' and channel in ('arm_on', 'arm_off')) as arm_at,
    min(at) filter (where funnel_step = 'first_open') as first_open_at,
    (array_agg(channel order by at) filter (where event_type = 'winnable' and channel in ('sug_measured', 'sug_legacy')))[1] as suggestion_source,
    (array_agg(puzzle_type order by at) filter (where event_type = 'winnable' and channel in ('sug_measured', 'sug_legacy')))[1] as suggestion_first_game,
    (array_agg(puzzle_type order by at) filter (where event_type = 'winnable' and channel in ('newrow_on', 'newrow_off')))[1] as new_row_lead_game,
    count(*) filter (where event_type = 'winnable' and channel in ('sug_tap_measured', 'sug_tap_legacy')) as suggestion_taps,
    count(*) filter (where event_type = 'winnable' and channel = 'daily_easy')   as daily_easy_served,
    count(*) filter (where event_type = 'winnable' and channel = 'daily_medium') as daily_medium_served,
    count(*) filter (where event_type = 'daily_solved') as daily_solved
  from e group by install_id
  having bool_or(event_type = 'winnable' and channel in ('arm_on', 'arm_off')) or bool_or(funnel_step = 'first_open')
)
select
  a.*,
  (a.first_open_at is not null) as is_new_install,
  coalesce(a.arm_at, a.first_open_at) as anchor_at,
  exists (select 1 from e x where x.install_id = a.install_id and x.event_type = 'start'
          and x.at >= coalesce(a.arm_at, a.first_open_at) and x.at < coalesce(a.arm_at, a.first_open_at) + interval '24 hours') as started_24h,
  exists (select 1 from e x where x.install_id = a.install_id and x.event_type = 'complete'
          and x.at >= coalesce(a.arm_at, a.first_open_at) and x.at < coalesce(a.arm_at, a.first_open_at) + interval '24 hours') as completed_24h,
  exists (select 1 from e x where x.install_id = a.install_id and x.event_type = 'app_open'
          and (x.at at time zone 'utc')::date = (coalesce(a.arm_at, a.first_open_at) at time zone 'utc')::date + 1) as back_next_day
from a;

-- One row per segment and group. before_rollout = new installs whose first open is earlier than the first arm event ever seen: a
-- comparison over time, so it also carries everything else that changed (release mix, crawlers). arm_off vs arm_on is the like-for-like
-- comparison. d1_eligible counts only installs whose anchor is at least two UTC dates old.
create or replace view public.winnable_first_readout with (security_invoker = true) as
with i as (
  select b.*, (select min(arm_at) from public.winnable_first_by_install where arm is not null) as rollout_start
  from public.winnable_first_by_install b
), g as (
  select case when is_new_install then 'new' else 'existing' end as segment,
         case when arm is not null then arm
              when is_new_install and (rollout_start is null or first_open_at < rollout_start) then 'before_rollout' end as grp,
         *
  from i
)
select
  segment, grp,
  count(*)                                                       as installs,
  count(*) filter (where started_24h)                            as started_24h,
  count(*) filter (where completed_24h)                          as completed_24h,
  round(100.0 * count(*) filter (where started_24h)   / nullif(count(*), 0), 1) as started_24h_pct,
  round(100.0 * count(*) filter (where completed_24h) / nullif(count(*), 0), 1) as completed_24h_pct,
  count(*) filter (where (anchor_at at time zone 'utc')::date <= (now() at time zone 'utc')::date - 2)                 as d1_eligible,
  count(*) filter (where (anchor_at at time zone 'utc')::date <= (now() at time zone 'utc')::date - 2 and back_next_day) as d1_returned,
  round(100.0 * count(*) filter (where (anchor_at at time zone 'utc')::date <= (now() at time zone 'utc')::date - 2 and back_next_day)
        / nullif(count(*) filter (where (anchor_at at time zone 'utc')::date <= (now() at time zone 'utc')::date - 2), 0), 1) as d1_pct,
  sum(daily_easy_served)   as daily_easy_served,
  sum(daily_medium_served) as daily_medium_served,
  sum(daily_solved)        as daily_solved,
  count(*) filter (where suggestion_source is not null) as saw_suggestion,
  sum(suggestion_taps)     as suggestion_taps
from g
where grp is not null
group by segment, grp;

-- Service role only, like puzzle_events.
revoke all on public.winnable_first_by_install from public, anon, authenticated;
revoke all on public.winnable_first_readout    from public, anon, authenticated;
grant select on public.winnable_first_by_install to service_role;
grant select on public.winnable_first_readout    to service_role;
