-- Durable rate-limit counters for the paid actions (generate-riddle, game creation). NOT APPLIED by this change: a later, explicit step.
-- One row per (scope, key, window). rv_rate_take adds the cost only while the total stays at or under the limit, in one statement,
-- so parallel requests and several machines cannot overshoot. Service role only. Keys are an address, a uid or an install id,
-- plus a scope name; rows older than a few days are purged by rv_purge_rate_counters.
-- Rollback: 20261130140000_rate_counters.rollback.sql
begin;

create table if not exists public.rv_rate_counters (
    scope        text not null check (scope ~ '^[a-z0-9_:.-]{1,60}$'),
    key          text not null check (char_length(key) between 1 and 200),
    window_start timestamptz not null,
    used         numeric not null default 0,
    updated_at   timestamptz not null default now(),
    primary key (scope, key, window_start)
);
create index if not exists rv_rate_counters_window_idx on public.rv_rate_counters (window_start);
alter table public.rv_rate_counters enable row level security;
revoke all on public.rv_rate_counters from public, anon, authenticated;

create or replace function public.rv_rate_take(p_scope text, p_key text, p_window_start timestamptz, p_cost numeric, p_limit numeric)
returns table (allowed boolean, used numeric)
language plpgsql security definer set search_path = public as $$
declare v_used numeric;
begin
    if p_cost < 0 or p_limit < 0 then raise exception 'negative cost or limit'; end if;
    if p_cost > p_limit then
        select c.used into v_used from public.rv_rate_counters c where c.scope = p_scope and c.key = p_key and c.window_start = p_window_start;
        return query select false, coalesce(v_used, 0::numeric);
        return;
    end if;
    insert into public.rv_rate_counters as c (scope, key, window_start, used)
    values (p_scope, p_key, p_window_start, p_cost)
    on conflict (scope, key, window_start)
    do update set used = c.used + p_cost, updated_at = now() where c.used + p_cost <= p_limit
    returning c.used into v_used;
    if v_used is null then
        select c.used into v_used from public.rv_rate_counters c where c.scope = p_scope and c.key = p_key and c.window_start = p_window_start;
        return query select false, coalesce(v_used, 0::numeric);
    else
        return query select true, v_used;
    end if;
end $$;

create or replace function public.rv_purge_rate_counters(p_keep_hours int default 72)
returns bigint language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
    delete from public.rv_rate_counters where window_start < now() - make_interval(hours => p_keep_hours);
    get diagnostics n = row_count;
    return n;
end $$;

revoke execute on function public.rv_rate_take(text, text, timestamptz, numeric, numeric) from public, anon, authenticated;
revoke execute on function public.rv_purge_rate_counters(int) from public, anon, authenticated;
grant execute on function public.rv_rate_take(text, text, timestamptz, numeric, numeric) to service_role;
grant execute on function public.rv_purge_rate_counters(int) to service_role;

commit;
