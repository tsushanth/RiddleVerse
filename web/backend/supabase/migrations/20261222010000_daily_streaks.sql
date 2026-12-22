-- Daily puzzle streaks, one row per account (routes/dailyStreak.routes.js, services/dailyStreaks.js). Additive: one new
-- table and one function, server (service role) only. Postgres, not Firestore: RiddleVerse's Firestore is on the free
-- tier, and every read and write here is a single row by primary key.
-- Days are UTC epoch days (floor(ms / 86400000)), the same numbering as the web and Android daily schedules.
-- Fields follow Android's DailySolveStreak (current, best, lastSolveDay, totalSolved) so the phone can use this row later.
-- Undo: 20261222010000_daily_streaks.rollback.sql.
begin;

create table if not exists public.daily_streaks (
    user_id text primary key,                     -- canonical account uid (Firebase uid; Supabase users map to it)
    current_streak integer not null default 0 check (current_streak >= 0),
    best_streak integer not null default 0 check (best_streak >= 0),
    last_solve_day integer,                       -- UTC epoch day of the last counted solve; null = never solved
    last_daily_number integer,                    -- "Daily #N" of that solve
    total_solved integer not null default 0 check (total_solved >= 0),
    source text not null default 'solve',         -- 'solve' | 'import' (first row carried over from a browser's local streak)
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- Records a solve of day p_day (Daily #p_number) in one statement, so two requests at once cannot both count it.
-- Counted only when p_day is after the last solve: the day after continues the streak, any gap restarts it at 1.
-- Returns the row and whether this call counted.
create or replace function public.record_daily_solve(p_user_id text, p_day integer, p_number integer)
returns jsonb
language plpgsql
set search_path = public, extensions, pg_temp
as $$
declare
    r public.daily_streaks;
    counted boolean := true;
begin
    insert into public.daily_streaks as s (user_id, current_streak, best_streak, last_solve_day, last_daily_number, total_solved)
    values (p_user_id, 1, 1, p_day, p_number, 1)
    on conflict (user_id) do update set
        current_streak = case when s.last_solve_day = p_day - 1 then s.current_streak + 1 else 1 end,
        best_streak = greatest(s.best_streak, case when s.last_solve_day = p_day - 1 then s.current_streak + 1 else 1 end),
        last_solve_day = p_day,
        last_daily_number = p_number,
        total_solved = s.total_solved + 1,
        updated_at = now()
    where s.last_solve_day is null or s.last_solve_day < p_day
    returning * into r;

    if r.user_id is null then
        counted := false;
        select * into r from public.daily_streaks where user_id = p_user_id;
    end if;

    return jsonb_build_object(
        'counted', counted,
        'current_streak', r.current_streak,
        'best_streak', r.best_streak,
        'last_solve_day', r.last_solve_day,
        'last_daily_number', r.last_daily_number,
        'total_solved', r.total_solved
    );
end;
$$;

alter table public.daily_streaks enable row level security;
revoke all privileges on public.daily_streaks from anon, authenticated, public;
grant all privileges on public.daily_streaks to service_role;
revoke all on function public.record_daily_solve(text, integer, integer) from anon, authenticated, public;
grant execute on function public.record_daily_solve(text, integer, integer) to service_role;

commit;
