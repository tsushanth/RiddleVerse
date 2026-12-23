-- Abandon counts that match the sessions behind them. ADDITIVE: replaces one function body (public.puzzle_monitoring_summary),
-- no table, column or index change. Rollback: 20261130120000_puzzle_summary_abandon_dedupe.rollback.sql
--
-- Why: with the Android result_telemetry flag on, an app that sat in the background for 45 s with a puzzle open sends an
-- `abandon`, and if the player comes back and finishes, the same session id later gets a `complete` or `fail`. The old
-- count (every abandon row) then counted that session as both. Now an abandon whose session id also has a complete or fail
-- row in the window is not counted as an abandon. Rows without a session id are counted as before. While the flag is off no
-- session has both rows, so the numbers do not change.
-- One scan of the window, grouped four ways.
create or replace function public.puzzle_monitoring_summary(p_days int default 7, p_platform text default 'all')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ev as materialized (
    select e.ts, e.install_id, e.platform, e.event_type, e.puzzle_type, e.duration_ms, e.error_message,
           (e.session_id is not null
            and bool_or(e.event_type in ('complete', 'fail')) over (partition by e.session_id)) as session_finished
    from public.puzzle_events e
    where e.ts >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 90)))
      and (coalesce(p_platform, 'all') = 'all' or e.platform = p_platform)
  )
  select jsonb_build_object(
    'activeInstalls', (select count(distinct install_id) from ev),
    'puzzles', coalesce((
      select jsonb_agg(x) from (select jsonb_build_object(
        'puzzleType', puzzle_type,
        'starts',     count(*) filter (where event_type = 'start'),
        'completes',  count(*) filter (where event_type = 'complete'),
        'fails',      count(*) filter (where event_type = 'fail'),
        'abandons',   count(*) filter (where event_type = 'abandon' and not session_finished),
        'hints',      count(*) filter (where event_type = 'hint'),
        'errors',     count(*) filter (where event_type = 'error'),
        'medianDurationMs', (percentile_cont(0.5) within group (order by duration_ms)
                              filter (where event_type = 'complete' and duration_ms is not null)),
        'android',    count(*) filter (where platform = 'android'),
        'web',        count(*) filter (where platform = 'web'),
        'lastSeen',   max(ts)) x
      from ev group by puzzle_type) g), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(x order by x->>'date') from (
        select jsonb_build_object(
          'date', to_char((ts at time zone 'UTC')::date, 'YYYY-MM-DD'),
          'starts',    count(*) filter (where event_type = 'start'),
          'completes', count(*) filter (where event_type = 'complete'),
          'errors',    count(*) filter (where event_type = 'error')) x
        from ev group by (ts at time zone 'UTC')::date) d), '[]'::jsonb),
    'topErrors', coalesce((
      select jsonb_agg(x order by (x->>'count')::int desc) from (
        select jsonb_build_object('puzzleType', puzzle_type, 'message', coalesce(error_message, ''),
                                  'count', count(*), 'lastSeen', max(ts)) x
        from ev where event_type = 'error'
        group by puzzle_type, coalesce(error_message, '')
        order by count(*) desc limit 50) t), '[]'::jsonb)
  );
$$;

revoke all on function public.puzzle_monitoring_summary(int, text) from public, anon, authenticated;
grant execute on function public.puzzle_monitoring_summary(int, text) to service_role;
