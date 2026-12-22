-- Rollback for 20261222020000_puzzle_pool.sql (the web falls back to the day sets when the pool is gone).
begin;
drop function if exists public.refresh_puzzle_pool(text, text);
drop function if exists public.refresh_puzzle_pool(text);
drop table if exists public.puzzle_pool;
drop function if exists public.puzzle_pool_size_level(integer);
drop function if exists public.puzzle_pool_wordsearch_size(text);
commit;
