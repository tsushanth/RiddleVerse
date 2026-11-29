-- The anonymous install id (the same one puzzle_events carries) of the device a push token belongs to. Written by the app
-- with every token registration, so campaign sends can be joined to opens and sessions. The backend works without this
-- column (devices then dedupe per token and cannot be measured), so it can be applied before or after the deploy.
alter table public.user_notification_tokens add column if not exists install_id text;
create index if not exists user_notification_tokens_install_id_idx on public.user_notification_tokens (install_id) where install_id is not null;
