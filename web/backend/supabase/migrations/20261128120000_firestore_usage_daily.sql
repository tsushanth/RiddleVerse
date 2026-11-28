-- Our own record of Firestore use (the free tier is 50,000 reads and 20,000 writes a day, reset at midnight Pacific).
-- One row per day, per scope and counter; each Fly machine writes its own absolute counts (scope = machine id) at most once
-- a minute, so there is no read-modify-write and no per-request write. Extra scopes: 'monitor' = Cloud Monitoring's figure for
-- every client (including the Android SDK), 'alerts' = which threshold alerts were already sent today.
-- Additive: one table and one view, server (service role) only. Measuring Firestore never reads or writes Firestore.
begin;

create table if not exists public.firestore_usage_daily (
    day date not null,
    scope text not null,
    counter text not null,
    value bigint not null default 0,
    updated_at timestamptz not null default now(),
    primary key (day, scope, counter)
);

alter table public.firestore_usage_daily enable row level security;
revoke all privileges on public.firestore_usage_daily from anon, authenticated, public;

-- The one query to read it:  select * from firestore_usage_summary order by day desc, counter;
create or replace view public.firestore_usage_summary with (security_invoker = true) as
select day, counter,
       coalesce(sum(value) filter (where scope not in ('monitor', 'alerts')), 0) as server_total,
       max(value) filter (where scope = 'monitor') as all_clients_total,
       max(updated_at) as updated_at
from public.firestore_usage_daily
group by day, counter;
revoke all privileges on public.firestore_usage_summary from anon, authenticated, public;

commit;
