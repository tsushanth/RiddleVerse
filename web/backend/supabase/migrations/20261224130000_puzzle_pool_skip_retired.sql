-- Rows marked status = 'retired' never enter the no-repeat pools (services/puzzlePool.js). First used for Word Prefixes
-- puzzles whose stored word list held too few real words after the 2026-12-24 dictionary clean (e.g. "ncr": acronym junk;
-- originals in public.puzzles_wordprefix_backup_20261224). Same function as 20261222020000_puzzle_pool.sql plus the
-- status filter on both candidate reads. To bring a row back: set its status to null and refresh its pool.
begin;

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
          and p.status is distinct from 'retired'
          and public.puzzle_pool_size_level(public.puzzle_pool_wordsearch_size(p.question)) = p_difficulty;
    else
        insert into pg_temp.puzzle_pool_candidates
        select p.puzzleid, p."timestamp", p.question
        from public.puzzles p
        where p.type = p_type and p.difficulty = p_difficulty and p.puzzleid is not null and p.question is not null
          and p.status is distinct from 'retired'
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
-- Then: select public.refresh_puzzle_pool(type, difficulty) for the affected pairs (the 2 AM UTC cron also does it).
