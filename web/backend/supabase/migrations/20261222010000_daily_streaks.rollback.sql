-- Drops the daily streaks. Roll the backend back first.
begin;
drop function if exists public.record_daily_solve(text, integer, integer);
drop table if exists public.daily_streaks;
commit;
