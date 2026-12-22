-- One row per distinct image-puzzle picture, per difficulty, with a stable position (services/imagePuzzlePool.js,
-- GET /api/image-puzzles/:difficulty/:index). The puzzles table holds many copies of the same picture (medium: 13,177 rows,
-- 504 pictures), so walking rows repeats pictures every few rounds. Computing the distinct set per request takes about a
-- second, hence a materialized view; refresh_image_puzzle_pool() rebuilds it (daily 2 AM UTC cron).
-- Additive and server (service role) only, like the puzzles table it reads. The newest row of each picture is kept.
begin;

create materialized view if not exists public.image_puzzle_pool as
select difficulty,
       (row_number() over (partition by difficulty order by puzzleid) - 1)::int as pos,
       puzzleid
from (
    select distinct on (difficulty, image_url) difficulty, puzzleid
    from (
        select p.difficulty, p.puzzleid, p."timestamp",
               substring(p.question from 'imageUrl[\\"]*:[\\"]*([^\\"]+)') as image_url
        from public.puzzles p
        where p.type = 'imagepuzzle'
    ) s
    where image_url is not null
    order by difficulty, image_url, "timestamp" desc
) d;

create unique index if not exists image_puzzle_pool_difficulty_pos on public.image_puzzle_pool (difficulty, pos);

revoke all on public.image_puzzle_pool from public, anon, authenticated;
grant select on public.image_puzzle_pool to service_role;

create or replace function public.refresh_image_puzzle_pool() returns void
language sql
security definer
set search_path = public, pg_temp
as $$ refresh materialized view public.image_puzzle_pool $$;

revoke all on function public.refresh_image_puzzle_pool() from public, anon, authenticated;
grant execute on function public.refresh_image_puzzle_pool() to service_role;

commit;
