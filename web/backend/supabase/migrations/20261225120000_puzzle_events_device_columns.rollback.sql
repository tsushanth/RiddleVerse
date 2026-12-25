-- Rollback for 20261225120000_puzzle_events_device_columns.sql. Run AFTER the backend is rolled back (the old backend never
-- writes these columns). Drops the view, then the six columns AND THEIR VALUES (export them first if they matter).
drop view if exists public.puzzle_events_real;
alter table public.puzzle_events drop column if exists device_model;
alter table public.puzzle_events drop column if exists sdk_int;
alter table public.puzzle_events drop column if exists installer;
alter table public.puzzle_events drop column if exists is_test_lab;
alter table public.puzzle_events drop column if exists robot_suspect;
alter table public.puzzle_events drop column if exists prtest;
notify pgrst, 'reload schema';
