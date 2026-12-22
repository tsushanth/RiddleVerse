-- Drops the image puzzle pool. Roll the backend back first (GET /api/image-puzzles then answers 503 and the web page falls
-- back to the day's set).
begin;
drop function if exists public.refresh_image_puzzle_pool();
drop materialized view if exists public.image_puzzle_pool;
commit;
