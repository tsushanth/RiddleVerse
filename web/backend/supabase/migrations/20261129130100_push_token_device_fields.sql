-- Two device fields the app sends with every push token registration:
--   install_id            the anonymous install id (the same one puzzle_events carries), so campaign sends can be joined
--                         to opens and sessions;
--   notifications_enabled whether the system will show this app's notifications (null = an older app that did not say).
-- The backend works without these columns (devices then dedupe per token, cannot be measured, and are assumed reachable),
-- so this can be applied before or after the deploy. It can be applied before or after 20261129130050_push_campaigns.sql
-- (that file also adds install_id, idempotently, because its outcome function reads it).
alter table public.user_notification_tokens add column if not exists install_id text;
alter table public.user_notification_tokens add column if not exists notifications_enabled boolean;
create index if not exists user_notification_tokens_install_id_idx on public.user_notification_tokens (install_id) where install_id is not null;
