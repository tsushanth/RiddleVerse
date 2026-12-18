-- Drops the RTDN paid records and the notification log. Roll the backend back first.
begin;
drop table if exists public.play_rtdn_events;
drop table if exists public.play_paid_records;
commit;
