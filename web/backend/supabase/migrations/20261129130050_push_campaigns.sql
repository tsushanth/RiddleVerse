-- Staged push campaigns (services/pushCampaign.js). Additive: three tables and one function, server (service role) only.
-- NOT applied by merging code: apply by hand when the campaign is approved.
--
--   push_campaigns          one row per campaign: the approved text, the deep link and the go/no-go (status).
--   push_campaign_sends     one row per device per campaign (the SHA-256 of the push token only: no token, no address).
--                           Unique on (campaign_id, token_hash), so a device is never sent the same campaign twice.
--                           arm = 'campaign' (sent to) or 'holdout' (assigned, never sent to). status 'unconfirmed' = see below.
--   push_campaign_outcomes  per campaign and arm: sends, opens and sessions within 24 h, refreshed by the tick.
--
-- Opens and sessions come from puzzle_events (event_type 'push_opened' with channel = campaign id, and 'app_open'),
-- joined through the install id the app registers with its push token (user_notification_tokens.install_id).
--
-- Order does not matter: the outcome function below names user_notification_tokens.install_id, and a `language sql` function
-- is checked when it is created, so this file adds that column itself (the same idempotent statement as
-- 20261129130100_push_token_device_fields.sql). Apply the two files in either order, or re-apply either one.
begin;

alter table public.user_notification_tokens add column if not exists install_id text;

create table if not exists public.push_campaigns (
    id text primary key check (id ~ '^[a-z0-9_]{1,24}$'),
    status text not null default 'draft' check (status in ('draft', 'approved', 'running', 'stopped', 'done')),
    texts jsonb,                                   -- {"en": {"title": "...", "body": "..."}, "de": {...}}
    deep_link text check (deep_link in ('daily', 'newest_game')),
    current_wave int,
    approved_at timestamptz,
    started_at timestamptz,
    stopped_at timestamptz,
    stop_reason text,
    last_tick_at timestamptz,
    created_at timestamptz not null default now()
);

create table if not exists public.push_campaign_sends (
    campaign_id text not null references public.push_campaigns (id),
    token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
    wave int not null,
    arm text not null check (arm in ('campaign', 'holdout')),
    status text not null check (status in ('pending', 'sent', 'failed', 'holdout', 'unconfirmed')),
    error_code text,
    freshness text,                                -- how recently the token was refreshed: d7, d30, d90, old
    language text,
    created_at timestamptz not null default now(), -- when the device was assigned (the start of its 24 h window)
    updated_at timestamptz not null default now(),
    primary key (campaign_id, token_hash)
);
-- 'unconfirmed': a row left 'pending' by a crash or a failed result write that a person resolved (delivery unknown; the device is
-- never sent again and is left out of the delivery rate). A copy of this file applied before 'unconfirmed' existed gets the wider
-- check here (the inline check above is named push_campaign_sends_status_check).
alter table public.push_campaign_sends drop constraint if exists push_campaign_sends_status_check;
alter table public.push_campaign_sends add constraint push_campaign_sends_status_check
    check (status in ('pending', 'sent', 'failed', 'holdout', 'unconfirmed'));
create index if not exists push_campaign_sends_day_idx on public.push_campaign_sends (created_at) where arm = 'campaign';

create table if not exists public.push_campaign_outcomes (
    campaign_id text not null references public.push_campaigns (id),
    arm text not null check (arm in ('campaign', 'holdout')),
    assigned bigint not null default 0,
    sent bigint not null default 0,
    failed bigint not null default 0,
    stale bigint not null default 0,              -- failed because the token was dead (uninstalled or expired)
    joinable bigint not null default 0,           -- devices whose install id is known, the only ones opens can be measured for
    opened bigint not null default 0,             -- joinable devices with a push_opened event within 24 h
    session_24h bigint not null default 0,        -- joinable devices with an app_open within 24 h
    computed_at timestamptz not null default now(),
    primary key (campaign_id, arm)
);

alter table public.push_campaigns enable row level security;
alter table public.push_campaign_sends enable row level security;
alter table public.push_campaign_outcomes enable row level security;
revoke all privileges on public.push_campaigns, public.push_campaign_sends, public.push_campaign_outcomes from anon, authenticated, public;

-- Per arm: how many devices were assigned, sent, failed, found dead, and (for devices with a known install id) opened
-- the push or opened the app within 24 h of being assigned. Hold-out devices have the same window.
create or replace function public.push_campaign_outcome_counts(p_campaign text)
returns table (arm text, assigned bigint, sent bigint, failed bigint, stale bigint, joinable bigint, opened bigint, session_24h bigint)
language sql stable security invoker set search_path = public as $$
    with s as (
        select x.arm, x.token_hash, x.status, x.error_code, x.created_at
        from public.push_campaign_sends x where x.campaign_id = p_campaign
    ),
    t as (
        select distinct encode(sha256(convert_to(fcm_token, 'UTF8')), 'hex') as token_hash, install_id
        from public.user_notification_tokens where install_id is not null
    ),
    j as (
        select distinct s.arm, s.token_hash, s.created_at, t.install_id
        from s join t on t.token_hash = s.token_hash
    )
    select a.arm, a.assigned, a.sent, a.failed, a.stale,
           coalesce(b.joinable, 0), coalesce(b.opened, 0), coalesce(b.sessions, 0)
    from (
        select s.arm,
               count(*) as assigned,
               count(*) filter (where s.status = 'sent') as sent,
               count(*) filter (where s.status = 'failed') as failed,
               count(*) filter (where s.status = 'failed' and s.error_code in ('messaging/registration-token-not-registered', 'messaging/invalid-registration-token')) as stale
        from s group by s.arm
    ) a
    left join (
        select j.arm,
               count(distinct j.install_id) as joinable,
               count(distinct j.install_id) filter (where exists (
                   select 1 from public.puzzle_events e
                   where e.install_id = j.install_id and e.event_type = 'push_opened' and e.channel = p_campaign
                     and e.ts >= j.created_at and e.ts < j.created_at + interval '24 hours')) as opened,
               count(distinct j.install_id) filter (where exists (
                   select 1 from public.puzzle_events e
                   where e.install_id = j.install_id and e.event_type = 'app_open'
                     and e.ts >= j.created_at and e.ts < j.created_at + interval '24 hours')) as sessions
        from j group by j.arm
    ) b on b.arm = a.arm;
$$;
revoke all on function public.push_campaign_outcome_counts(text) from anon, authenticated, public;

commit;
