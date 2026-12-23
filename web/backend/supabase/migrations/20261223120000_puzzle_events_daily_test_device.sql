-- Puzzle events (ADDITIVE ONLY): two nullable columns, no data rewritten.
--   is_daily        true when the puzzle was the shared daily puzzle, false for ordinary play; null for rows written
--                   before Android 210, for web rows and for app-level events.
--   is_test_device  Android only: the app says it runs on a test device (Firebase Test Lab / Play pre-launch robot,
--                   an instrumentation test harness, or the monkey). null for web rows and rows before Android 210.
-- Rollback: 20261223120000_puzzle_events_daily_test_device.rollback.sql
alter table public.puzzle_events add column if not exists is_daily boolean;
alter table public.puzzle_events add column if not exists is_test_device boolean;
