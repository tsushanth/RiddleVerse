-- "Leaderboard name" chosen by a player (web Settings, app Settings from 215). One row per key the player's leaderboard
-- rows use: the uid (web rows) and the lowercased account email (Android rows, user_id = email). Written and read only by
-- the backend with the service key (services/leaderboardNames.js); RLS on with no policies, so anon/authenticated get nothing.
create table if not exists public.leaderboard_names (
    user_id      text primary key,
    display_name text not null check (char_length(display_name) between 2 and 20),
    updated_at   timestamptz not null default now()
);
alter table public.leaderboard_names enable row level security;
revoke all on public.leaderboard_names from anon, authenticated;
