-- Referral source cohorts on top of public.puzzle_events (ADDITIVE ONLY, idempotent, read-only view).
-- NOT applied by anyone. It reads rows that exist only after the Android build that reads the Play Install Referrer ships
-- AND the remote flag install_referrer_read is switched on; until then the view is empty. No table or column is added:
-- the source label rides in the existing puzzle_events.channel column (20261122120000_telegram_bot.sql).
--
-- Event model (anonymous, keyed by the client-generated install_id): event_type = 'install_referrer', puzzle_type = 'app',
-- channel = one of none | organic | invite | share | web | ads | other (docs/install-referrer.md). At most one per install. The raw referrer string and any
-- invite code are never sent.
--
-- "Referred player who came back on day 2" = an install whose referrer_source is invite or share AND which has an app_open
-- row with days_since_install = 1 (same definition as retention_by_cohort.d1_returned). Reported next to the organic cohort.
-- Rollback: 20261129120000_referrer_cohorts.rollback.sql

create or replace view public.referrer_cohorts with (security_invoker = true) as
with src as (
  select install_id, (array_agg(channel order by ts))[1] as referrer_source, min(ts) as reported_at
  from public.puzzle_events
  where event_type = 'install_referrer' and channel is not null
  group by install_id
), opens as (
  select install_id,
         bool_or(days_since_install = 1) as d1,
         bool_or(days_since_install >= 1) as later_day
  from public.puzzle_events
  where event_type = 'app_open' and days_since_install is not null
  group by install_id
)
select
  (s.reported_at at time zone 'UTC')::date                              as cohort_date,
  s.referrer_source,
  count(*)                                                              as installs,
  count(*) filter (where f.first_puzzle_completed_at is not null)       as first_puzzle_completed,
  count(*) filter (where coalesce(o.d1, false))                         as d1_returned,
  count(*) filter (where coalesce(o.later_day, false))                  as returned_any_later_day
from src s
left join public.funnel_by_install f on f.install_id = s.install_id
left join opens o on o.install_id = s.install_id
group by 1, 2;

-- Read-only, service role only (same posture as puzzle_events and the funnel views).
revoke all on public.referrer_cohorts from public, anon, authenticated;
grant select on public.referrer_cohorts to service_role;
