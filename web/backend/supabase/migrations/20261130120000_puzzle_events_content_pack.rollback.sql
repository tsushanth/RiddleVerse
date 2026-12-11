-- Rollback for 20261130120000_puzzle_events_content_pack.sql (drops ONLY objects it created; the column's values are lost).
drop view if exists public.content_pack_return_by_cohort;
drop view if exists public.content_pack_reach_daily;
drop view if exists public.content_pack_outcomes;
drop index if exists public.puzzle_events_content_pack_idx;
alter table public.puzzle_events drop column if exists content_pack_id;
