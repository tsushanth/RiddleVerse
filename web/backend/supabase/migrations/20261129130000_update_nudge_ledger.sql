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
    wave_progress    jsonb not null default '{}'::jsonb,   -- {"1": {"complete": true, ...}}: which waves ran to their end
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);

create table if not exists public.update_nudge_ledger (
    campaign_id         text not null references public.update_nudge_campaigns (campaign_id),
    email_hash          text not null check (email_hash ~ '^[0-9a-f]{32}$'),
    key_id              text not null default 'k1' check (key_id ~ '^[a-z0-9]{1,8}$'),   -- which secret made email_hash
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
    key_id      text not null default 'k1' check (key_id ~ '^[a-z0-9]{1,8}$'),
    reason      text not null check (reason in ('unsubscribe', 'bounce', 'complaint', 'manual')),
    campaign_id text,
    created_at  timestamptz not null default now()
);

-- Verified provider events (and self-test events). An event for a message id the ledger does not know yet is kept here
-- (matched = false) and applied once the id is recorded. Provider message ids only, never an address.
create table if not exists public.update_nudge_webhook_events (
    event_id    text primary key,
    event_type  text not null,
    email_id    text,
    bounce_type text,
    campaign_id text,
    selftest    boolean not null default false,
    matched     boolean not null default false,
    received_at timestamptz not null default now()
);
create index if not exists update_nudge_webhook_events_pending_idx on public.update_nudge_webhook_events (event_id) where matched = false;
create index if not exists update_nudge_webhook_events_campaign_idx on public.update_nudge_webhook_events (campaign_id) where campaign_id is not null;

-- Ties a key id to its secret (a check value, not the secret) so a changed secret under the same id is noticed.
create table if not exists public.update_nudge_key_checks (
    key_id      text primary key check (key_id ~ '^[a-z0-9]{1,8}$'),
    check_value text not null,
    created_at  timestamptz not null default now()
);

alter table public.update_nudge_campaigns enable row level security;
alter table public.update_nudge_ledger enable row level security;
alter table public.update_nudge_suppressions enable row level security;
alter table public.update_nudge_webhook_events enable row level security;
alter table public.update_nudge_key_checks enable row level security;
revoke all privileges on public.update_nudge_campaigns, public.update_nudge_ledger, public.update_nudge_suppressions, public.update_nudge_webhook_events, public.update_nudge_key_checks from anon, authenticated, public;

commit;
