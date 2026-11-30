-- Removes the update-nudge ledger. The suppression list goes with it: export it first if any mail was ever sent.
drop table if exists public.update_nudge_webhook_events;
drop table if exists public.update_nudge_key_checks;
drop table if exists public.update_nudge_ledger;
drop table if exists public.update_nudge_suppressions;
drop table if exists public.update_nudge_campaigns;
