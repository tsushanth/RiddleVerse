-- Supabase project RiddleVerse (uujjodxicvifmiwlimob): the Android app's fallback for the Firestore features (owner, 24 Dec 2026:
-- "supabase becomes source when firebase fails so no feature stops working due to firebase").
-- Applied on 2026-12-24 through the Management API; this file keeps the repo in step with the database.
--
-- What the app keeps here (dual-written next to Firestore, read when Firestore fails, times out or is not initialised):
--   rv_fallback_topics      preferred topics of a signed-in account        (Firestore user_topics/{email})
--   rv_fallback_rankings    the player's best score + percentile per game  (Firestore user_rankings/{uid}_{type}_{difficulty})
--   rv_global_puzzle_stats  shared score ranges used for percentiles       (Firestore global_puzzle_stats/{type}_{difficulty})
--
-- Ownership: the app has only the publishable (anon) key and most players sign in with Firebase, not Supabase, so rows belong to
-- the INSTALL. Each install makes a random 256-bit secret, keeps it on the phone and sends it in the "x-rv-secret" header; rows
-- carry owner_key = sha256(secret) and RLS lets a request see and change only rows whose owner_key matches the hash of its own
-- header. Without a header (or with a short one) the owner key is null and nothing matches. Global stats are shared aggregates:
-- anyone may read them, and they change only through the two functions below, which validate their input.
-- Backfill happens on the phone only (a one-time copy of docs that install already read from Firestore); nothing scans Firestore.
-- Undo: 20261224120000_rv_firebase_fallback.rollback.sql
begin;

create or replace function public.rv_request_owner_key()
returns text language sql stable set search_path = public, extensions, pg_temp as $$
    select case when char_length(s) between 32 and 200 then encode(extensions.digest(s, 'sha256'), 'hex') end
    from (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-rv-secret', '') as s) t
$$;
revoke execute on function public.rv_request_owner_key() from public;
grant execute on function public.rv_request_owner_key() to anon, authenticated, service_role;

-- ---- preferred topics ----
create table if not exists public.rv_fallback_topics (
    owner_key  text not null check (owner_key ~ '^[0-9a-f]{64}$'),
    account    text not null check (char_length(account) between 1 and 320),
    topics     jsonb not null default '[]'::jsonb
               check (jsonb_typeof(topics) = 'array' and jsonb_array_length(topics) <= 100 and pg_column_size(topics) <= 16384),
    updated_at timestamptz not null default now(),
    primary key (owner_key, account)
);
alter table public.rv_fallback_topics enable row level security;
revoke all on public.rv_fallback_topics from public, anon, authenticated;
grant select, insert, update on public.rv_fallback_topics to anon, authenticated;
drop policy if exists rv_fallback_topics_select on public.rv_fallback_topics;
drop policy if exists rv_fallback_topics_insert on public.rv_fallback_topics;
drop policy if exists rv_fallback_topics_update on public.rv_fallback_topics;
create policy rv_fallback_topics_select on public.rv_fallback_topics for select to anon, authenticated
    using (owner_key = public.rv_request_owner_key());
create policy rv_fallback_topics_insert on public.rv_fallback_topics for insert to anon, authenticated
    with check (owner_key = public.rv_request_owner_key());
create policy rv_fallback_topics_update on public.rv_fallback_topics for update to anon, authenticated
    using (owner_key = public.rv_request_owner_key()) with check (owner_key = public.rv_request_owner_key());

-- ---- the player's own rankings ----
create table if not exists public.rv_fallback_rankings (
    owner_key          text not null check (owner_key ~ '^[0-9a-f]{64}$'),
    user_id            text not null check (char_length(user_id) between 1 and 128),
    puzzle_type        text not null check (char_length(puzzle_type) between 1 and 80),
    difficulty         text not null check (char_length(difficulty) between 1 and 40),
    best_score         integer not null check (best_score between 0 and 100000000),
    current_percentile integer not null check (current_percentile between 0 and 100),
    last_updated       bigint not null default 0,
    updated_at         timestamptz not null default now(),
    primary key (owner_key, user_id, puzzle_type, difficulty)
);
alter table public.rv_fallback_rankings enable row level security;
revoke all on public.rv_fallback_rankings from public, anon, authenticated;
grant select, insert, update on public.rv_fallback_rankings to anon, authenticated;
drop policy if exists rv_fallback_rankings_select on public.rv_fallback_rankings;
drop policy if exists rv_fallback_rankings_insert on public.rv_fallback_rankings;
drop policy if exists rv_fallback_rankings_update on public.rv_fallback_rankings;
create policy rv_fallback_rankings_select on public.rv_fallback_rankings for select to anon, authenticated
    using (owner_key = public.rv_request_owner_key());
create policy rv_fallback_rankings_insert on public.rv_fallback_rankings for insert to anon, authenticated
    with check (owner_key = public.rv_request_owner_key());
create policy rv_fallback_rankings_update on public.rv_fallback_rankings for update to anon, authenticated
    using (owner_key = public.rv_request_owner_key()) with check (owner_key = public.rv_request_owner_key());

-- ---- shared score ranges (read by all, changed only by the functions) ----
create table if not exists public.rv_global_puzzle_stats (
    puzzle_type            text not null check (char_length(puzzle_type) between 1 and 80),
    difficulty             text not null check (char_length(difficulty) between 1 and 40),
    min_score              integer not null,
    max_score              integer not null,
    percentile_breakpoints jsonb not null default '{}'::jsonb check (jsonb_typeof(percentile_breakpoints) = 'object'),
    total_players          integer not null default 0 check (total_players >= 0),
    last_updated           bigint not null default 0,
    updated_at             timestamptz not null default now(),
    primary key (puzzle_type, difficulty)
);
alter table public.rv_global_puzzle_stats enable row level security;
revoke all on public.rv_global_puzzle_stats from public, anon, authenticated;
grant select on public.rv_global_puzzle_stats to anon, authenticated;
drop policy if exists rv_global_puzzle_stats_read on public.rv_global_puzzle_stats;
create policy rv_global_puzzle_stats_read on public.rv_global_puzzle_stats for select to anon, authenticated using (true);

create or replace function public.rv_breakpoints(p_min integer, p_max integer)
returns jsonb language sql immutable set search_path = public, extensions, pg_temp as $$
    select jsonb_build_object(
        '10', p_min + trunc((p_max - p_min) * 0.10)::int,
        '25', p_min + trunc((p_max - p_min) * 0.25)::int,
        '50', p_min + trunc((p_max - p_min) * 0.50)::int,
        '75', p_min + trunc((p_max - p_min) * 0.75)::int,
        '90', p_min + trunc((p_max - p_min) * 0.90)::int,
        '95', p_min + trunc((p_max - p_min) * 0.95)::int)
$$;

-- Same update as the app's Firestore transaction (CompetitiveRankingManager.updateGlobalStats), in one statement.
create or replace function public.rv_record_global_score(p_puzzle_type text, p_difficulty text, p_score integer)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare d_min integer; d_max integer; v_min integer; v_max integer; v_total integer;
begin
    if p_puzzle_type is null or char_length(p_puzzle_type) not between 1 and 80
       or p_difficulty is null or char_length(p_difficulty) not between 1 and 40
       or p_score is null or p_score not between 0 and 100000000 then
        raise exception 'invalid score';
    end if;
    case lower(p_difficulty)
        when 'easy' then d_min := 50; d_max := 500;
        when 'medium' then d_min := 100; d_max := 800;
        when 'hard' then d_min := 200; d_max := 1200;
        else d_min := 100; d_max := 600;
    end case;
    select s.min_score, s.max_score, s.total_players into v_min, v_max, v_total
      from public.rv_global_puzzle_stats s where s.puzzle_type = p_puzzle_type and s.difficulty = p_difficulty for update;
    if not found then v_min := d_min; v_max := d_max; v_total := 1; end if;
    v_min := least(case when v_min > 0 then v_min else p_score end, p_score);
    v_max := greatest(v_max, p_score);
    insert into public.rv_global_puzzle_stats as s (puzzle_type, difficulty, min_score, max_score, percentile_breakpoints, total_players, last_updated, updated_at)
    values (p_puzzle_type, p_difficulty, v_min, v_max, public.rv_breakpoints(v_min, v_max), v_total + 1,
            (extract(epoch from now()) * 1000)::bigint, now())
    on conflict (puzzle_type, difficulty) do update set
        min_score = excluded.min_score, max_score = excluded.max_score, percentile_breakpoints = excluded.percentile_breakpoints,
        total_players = excluded.total_players, last_updated = excluded.last_updated, updated_at = now();
end $$;

-- Device-side backfill: copies a Firestore global-stats doc the phone already read, only when Supabase has fewer players for it.
create or replace function public.rv_seed_global_stats(p_puzzle_type text, p_difficulty text, p_min integer, p_max integer, p_total integer)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
    if p_puzzle_type is null or char_length(p_puzzle_type) not between 1 and 80
       or p_difficulty is null or char_length(p_difficulty) not between 1 and 40
       or p_min is null or p_max is null or p_min < 0 or p_max < p_min or p_max > 100000000
       or p_total is null or p_total not between 0 and 100000000 then
        raise exception 'invalid stats';
    end if;
    insert into public.rv_global_puzzle_stats as s (puzzle_type, difficulty, min_score, max_score, percentile_breakpoints, total_players, last_updated, updated_at)
    values (p_puzzle_type, p_difficulty, p_min, p_max, public.rv_breakpoints(p_min, p_max), p_total, (extract(epoch from now()) * 1000)::bigint, now())
    on conflict (puzzle_type, difficulty) do update set
        min_score = excluded.min_score, max_score = excluded.max_score, percentile_breakpoints = excluded.percentile_breakpoints,
        total_players = excluded.total_players, last_updated = excluded.last_updated, updated_at = now()
    where s.total_players < excluded.total_players;
end $$;

revoke execute on function public.rv_breakpoints(integer, integer) from public;
revoke execute on function public.rv_record_global_score(text, text, integer) from public;
revoke execute on function public.rv_seed_global_stats(text, text, integer, integer, integer) from public;
grant execute on function public.rv_breakpoints(integer, integer) to anon, authenticated, service_role;
grant execute on function public.rv_record_global_score(text, text, integer) to anon, authenticated, service_role;
grant execute on function public.rv_seed_global_stats(text, text, integer, integer, integer) to anon, authenticated, service_role;

commit;
