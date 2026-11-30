drop index if exists public.user_notification_tokens_install_id_idx;
alter table public.user_notification_tokens drop column if exists notifications_enabled;
alter table public.user_notification_tokens drop column if exists install_id;
