-- Rollback for 20261223120000_puzzle_events_daily_test_device.sql. Drops the two columns AND THEIR VALUES: run only on
-- purpose, after exporting them if they matter.
alter table public.puzzle_events drop column if exists is_test_device;
alter table public.puzzle_events drop column if exists is_daily;
