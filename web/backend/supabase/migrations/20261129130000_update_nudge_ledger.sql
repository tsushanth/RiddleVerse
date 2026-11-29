-- Ledger for the update-nudge email campaign (services/updateNudge). NOT APPLIED by this change: a later, explicit step.
-- Stores a keyed hash of each address (never the address), who was mailed or held out, wave, variant, outcome, and the
-- suppression list (unsubscribe, bounce, complaint). Additive; server (service role) only, no privilege for anon.
-- Rollback: 20261129130000_update_nudge_ledger.rollback.sql
begin;

create table if not exists public.update_nudge_campaigns (
    campaign_id      text primary key check (campaign_id ~ '^[a-z0-9_-]{3,40}$'),
    text_fingerprint text not null,
    target_build     integer,
    state            text not null default 'active' check (state in ('active', 'halted', 'killed', 'done')),
    halted_reason    text,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);

create table if not exists public.update_nudge_ledger (
    campaign_id         text not null references public.update_nudge_campaigns (campaign_id),
    email_hash          text not null check (email_hash ~ '^[0-9a-f]{32}$'),
    arm                 text not null check (arm in ('send', 'holdout')),
    variant             text,
    wave                integer not null check (wave >= 1),
    state               text not null check (state in ('held_out', 'sending', 'sent', 'failed', 'bounced', 'complained')),
    provider_message_id text,
    error_code          text,
    created_at          timestamptz not null default now(),
    sent_at             timestamptz,
    delivered_at        timestamptz,
    bounced_at          timestamptz,
    complained_at       timestamptz,
    clicked_at          timestamptz,
    unsubscribed_at     timestamptz,
    primary key (campaign_id, email_hash)
);
create index if not exists update_nudge_ledger_sent_idx on public.update_nudge_ledger (sent_at) where sent_at is not null;
create index if not exists update_nudge_ledger_message_idx on public.update_nudge_ledger (provider_message_id) where provider_message_id is not null;

create table if not exists public.update_nudge_suppressions (
    email_hash  text primary key check (email_hash ~ '^[0-9a-f]{32}$'),
    reason      text not null check (reason in ('unsubscribe', 'bounce', 'complaint', 'manual')),
    campaign_id text,
    created_at  timestamptz not null default now()
);

alter table public.update_nudge_campaigns enable row level security;
alter table public.update_nudge_ledger enable row level security;
alter table public.update_nudge_suppressions enable row level security;
revoke all privileges on public.update_nudge_campaigns, public.update_nudge_ledger, public.update_nudge_suppressions from anon, authenticated, public;

commit;
