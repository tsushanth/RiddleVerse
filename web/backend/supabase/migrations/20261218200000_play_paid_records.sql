-- Who has paid on Google Play, from Real-time developer notifications (services/playPaidRecords.js). Additive: two new
-- tables, server (service role) only. Nothing reads them unless the code that writes them is deployed.
begin;

-- One row per purchase token, as Google last described it. The raw token is kept because Google answers only for it.
create table if not exists public.play_paid_records (
    token_hash text primary key,                  -- SHA-256 of the purchase token
    purchase_token text not null,
    kind text not null check (kind in ('subscription', 'one_time')),
    user_id text,                                 -- RiddleVerse account (users.user_id) when known; null = not linked yet
    product_id text,
    base_plan_id text,
    offer_id text,
    state text,                                   -- subscriptionState, or PURCHASED / CANCELED / PENDING for one-time products
    entitled boolean not null default false,      -- paid up and not expired when last looked up
    paid boolean not null default false,          -- money changed hands at least once (not a pending purchase or an unpaid trial)
    expires_at timestamptz,
    auto_renewing boolean,
    latest_order_id text,
    test_purchase boolean not null default false,
    obfuscated_account_id text,                   -- externalAccountIdentifiers.obfuscatedExternalAccountId
    linked_token_hash text,                       -- linkedPurchaseToken (upgrade / resubscribe), hashed
    started_at timestamptz,
    voided_at timestamptz,                        -- refunded, charged back or revoked (voidedPurchaseNotification)
    voided_order_id text,
    voided_refund_type integer,
    last_notification_type integer,
    last_notification_at timestamptz,
    last_verified_at timestamptz,
    source text,                                  -- rtdn | backfill
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists play_paid_records_user_idx on public.play_paid_records (user_id);

-- Every notification that reached POST /api/play/rtdn (audit; a repeated delivery rewrites its row).
create table if not exists public.play_rtdn_events (
    message_id text primary key,                  -- Pub/Sub messageId
    kind text not null,                           -- subscription | one_time | voided | test | other
    notification_type integer,
    token_hash text,
    user_id text,
    event_time timestamptz,
    outcome text,
    received_at timestamptz not null default now()
);
create index if not exists play_rtdn_events_received_idx on public.play_rtdn_events (received_at desc);

alter table public.play_paid_records enable row level security;
alter table public.play_rtdn_events enable row level security;
revoke all privileges on public.play_paid_records, public.play_rtdn_events from anon, authenticated, public;
grant all privileges on public.play_paid_records, public.play_rtdn_events to service_role;

commit;
