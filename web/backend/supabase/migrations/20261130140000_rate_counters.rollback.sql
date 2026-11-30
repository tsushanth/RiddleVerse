-- Removes the durable rate counters. The in-memory limiters keep working.
drop function if exists public.rv_rate_take(text, text, timestamptz, numeric, numeric);
drop function if exists public.rv_purge_rate_counters(int);
drop table if exists public.rv_rate_counters;
