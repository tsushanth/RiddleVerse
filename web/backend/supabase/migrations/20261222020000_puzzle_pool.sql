-- No-repeat pools for the web games that used to cycle a small day set (3, 5 or 10 puzzles; some medium sets were five
-- copies of one puzzle). One row per distinct puzzle per type and difficulty with a stable position
-- (services/puzzlePool.js, GET /api/puzzle-pool/:type/:difficulty/:index); the web page shuffles the positions on the device.
-- Distinct = same question text once ids, timestamps and puzzle numbers inside it are removed, case and spacing ignored;
-- the newest row of each is kept. Each type and difficulty reads its newest 5,000 rows (the large medium pools repeat the
-- same ~100-180 puzzles; deeper reads add little and cost seconds).
-- A table refreshed one type and difficulty per call (refresh_puzzle_pool(type, difficulty), atomic per call), not one
-- materialized view: rebuilding everything at once takes far longer than the API's 8 s statement timeout (one large type
-- alone took 6-8 s cold). The daily 2 AM UTC cron refreshes every pair.
-- Memory Pairs (memorypreviouspair) is not pooled: the page generates it in the browser (phonememory/localPuzzles.js).
-- Additive and server (service role) only, like the puzzles table it reads.
begin;

create table if not exists public.puzzle_pool (
    type text not null,
    difficulty text not null,
    pos integer not null,
    puzzleid text not null,
    primary key (type, difficulty, pos)
);

alter table public.puzzle_pool enable row level security; -- no policies: only the service role reads it
revoke all on public.puzzle_pool from public, anon, authenticated;
grant select on public.puzzle_pool to service_role;

-- Word search: the stored difficulty does not follow the grid ("easy" holds 573 boards of 5x5 and 1,143 of 15x15, the newest
-- being 15x15), so its pool is filled by real board size: easy up to 8x8, medium 9x9 to 12x12, hard 13x13 and up (levels 3-5
-- on the web). The size is read the way the web reads the board (wordSearchData.normalizeWordSearch): null when unplayable.
create or replace function public.puzzle_pool_wordsearch_size(q text) returns integer
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
    j jsonb;
    g jsonb;
    w jsonb;
    k text;
    n_rows integer;
    width integer;
begin
    if q is null then return null; end if;
    j := q::jsonb;
    -- same unwrapping as the web parser (puzzleUtils.parseJsonField): a JSON string inside a string, a "question" wrapper
    for i in 1..3 loop
        if jsonb_typeof(j) = 'string' then j := (j #>> '{}')::jsonb;
        elsif jsonb_typeof(j) = 'object' and jsonb_typeof(j->'question') = 'string' then
            begin j := (j - 'question') || ((j->>'question')::jsonb); exception when others then exit; end;
        else exit;
        end if;
    end loop;
    if jsonb_typeof(j) <> 'object' then return null; end if;
    foreach k in array array['grid', 'matrix', 'board', 'letters', 'rows'] loop
        if jsonb_typeof(j->k) = 'array' and jsonb_array_length(j->k) > 0 then g := j->k; exit; end if;
    end loop;
    foreach k in array array['words', 'wordList', 'word_list', 'wordlist'] loop
        if jsonb_typeof(j->k) in ('array', 'string') then w := j->k; exit; end if;
    end loop;
    if g is null or w is null then return null; end if;    -- the web cannot play it (wordSearchData.normalizeWordSearch)
    n_rows := jsonb_array_length(g);
    width := case jsonb_typeof(g->0)
                 when 'array' then jsonb_array_length(g->0)
                 when 'string' then length(regexp_replace(g->>0, '\s+', '', 'g'))
             end;
    if width is null or width < 1 then return null; end if;
    return greatest(n_rows, width);
exception when others then
    return null;                                            -- not JSON: not playable
end;
$$;

revoke all on function public.puzzle_pool_wordsearch_size(text) from public, anon, authenticated;

create or replace function public.puzzle_pool_size_level(size integer) returns text
language sql
immutable
as $$ select case when size is null then null when size <= 8 then 'easy' when size <= 12 then 'medium' else 'hard' end $$;

revoke all on function public.puzzle_pool_size_level(integer) from public, anon, authenticated;

create or replace function public.refresh_puzzle_pool(p_type text, p_difficulty text) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    n integer;
begin
    if p_type not in ('letterset', 'uniqueobject', 'memorystory', 'wordsnake', 'memoryretention', 'wordsearch',
                      'math', 'wordprefix', 'antonyms', 'trivia', 'synonyms', 'memorysequencing',
                      'memoryprevioussingle', 'realorai', 'crossword', 'sentencetransitions', 'conversion') then
        raise exception 'no puzzle pool for type %', p_type;
    end if;
    if p_difficulty not in ('easy', 'medium', 'hard') then
        raise exception 'difficulty must be easy, medium or hard, not %', p_difficulty;
    end if;

    delete from public.puzzle_pool where type = p_type and difficulty = p_difficulty;

    -- candidates: the newest 5,000 rows of this type and difficulty; for word search, every row whose board size is this level
    drop table if exists pg_temp.puzzle_pool_candidates;
    create temp table puzzle_pool_candidates (puzzleid text, ts timestamptz, question text) on commit drop;
    if p_type = 'wordsearch' then
        insert into pg_temp.puzzle_pool_candidates
        select p.puzzleid, p."timestamp", p.question
        from public.puzzles p
        where p.type = 'wordsearch' and p.puzzleid is not null and p.question is not null
          and public.puzzle_pool_size_level(public.puzzle_pool_wordsearch_size(p.question)) = p_difficulty;
    else
        insert into pg_temp.puzzle_pool_candidates
        select p.puzzleid, p."timestamp", p.question
        from public.puzzles p
        where p.type = p_type and p.difficulty = p_difficulty and p.puzzleid is not null and p.question is not null
        order by p."timestamp" desc -- plain "desc": the (type, difficulty, timestamp) index serves it without a sort
        limit 5000;
    end if;

    insert into public.puzzle_pool (type, difficulty, pos, puzzleid)
    with recent as (
        select p_difficulty as difficulty, c.puzzleid, c.ts, c.question from pg_temp.puzzle_pool_candidates c
    ),
    exact as (
        -- exact copies first (cheap), so the id-stripping below runs on few texts
        select distinct on (difficulty, md5(question)) difficulty, puzzleid, ts, question
        from recent
        order by difficulty, md5(question), ts desc nulls last
    ),
    keyed as (
        select difficulty, puzzleid, ts,
               md5(lower(regexp_replace(
                   regexp_replace(question, '"?\\?"?(puzzleId|timestamp|generatedAt|createdAt|puzzleNumber)\\?"?\s*:\s*\\?"?[^,}\\"]*\\?"?,?', '', 'g'),
                   '\s+', ' ', 'g'))) as content_key
        from exact
    ),
    distinct_puzzles as (
        select distinct on (difficulty, content_key) difficulty, puzzleid
        from keyed
        order by difficulty, content_key, ts desc nulls last
    )
    select p_type, difficulty, (row_number() over (partition by difficulty order by puzzleid) - 1)::int, puzzleid
    from distinct_puzzles;

    get diagnostics n = row_count;
    return n;
end;
$$;

revoke all on function public.refresh_puzzle_pool(text, text) from public, anon, authenticated;
grant execute on function public.refresh_puzzle_pool(text, text) to service_role;

commit;
-- Fill: select public.refresh_puzzle_pool(type, difficulty) for each pair (one call each; the backend cron does the same).
