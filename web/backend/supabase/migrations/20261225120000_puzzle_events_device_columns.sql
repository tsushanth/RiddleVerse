-- puzzle_events device fields for robot filtering (2026-12-25, owner-approved; privacy approval granted).
-- Supabase project uujjodxicvifmiwlimob. Applied with the Management API BEFORE the backend change that writes these columns
-- (services/deviceTags.js, POST /api/puzzle-events). Idempotent.
-- Data change: an Android event may now keep the phone model, Android API level, installing store package and three flags
-- (Firebase Test Lab, robot guess, debug build). No serial, Android ID, advertising id, account or IP. All nullable: web rows
-- and older app versions send none of them and keep working.
-- robot_suspect stored = app value OR is_test_lab OR (installer present and not com.android.vending) OR known robot model
-- (same rule as app-failure-reporter, lifecycle, kreativekoala /api/feedback).
-- Rollback: 20261225120000_puzzle_events_device_columns.rollback.sql (after the backend is rolled back).

alter table public.puzzle_events add column if not exists device_model text check (device_model is null or char_length(device_model) <= 64);
alter table public.puzzle_events add column if not exists sdk_int integer check (sdk_int is null or sdk_int between 1 and 99);
alter table public.puzzle_events add column if not exists installer text check (installer is null or char_length(installer) <= 100);
alter table public.puzzle_events add column if not exists is_test_lab boolean;
alter table public.puzzle_events add column if not exists robot_suspect boolean;
alter table public.puzzle_events add column if not exists prtest boolean;
comment on column public.puzzle_events.device_model is 'Build.MODEL as the app sent it (optionally after the manufacturer). Null = web, or app before the 2026-12-25 device tags.';
comment on column public.puzzle_events.robot_suspect is 'App guess OR Test Lab OR installer other than com.android.vending OR known store robot model (backend services/deviceTags.js). Backfilled 2026-12-25 for Test Lab rows and release-burst installs.';

-- Backfill what the stored rows allow (Android rows with no device fields only).
-- 1. The app said it runs on a test device (Test Lab / pre-launch robot / harness / monkey).
update public.puzzle_events set is_test_lab = true, robot_suspect = true
 where platform = 'android' and is_test_device is true and is_test_lab is null;
-- 2. Address in Firebase Test Lab's published ranges.
update public.puzzle_events set robot_suspect = true
 where platform = 'android' and traffic = 'testlab' and robot_suspect is null;
-- 3. Release-burst installs: a fresh install whose first event came within 1 h of its version's first event anywhere and that
--    was never seen again after 2 h (every release from 189 to 213 has 2-3 of these, ~10 events each, sign-in + starter in the
--    same minute: Play pre-launch robots that the app's test-device check misses).
with v as (
  select app_version, min(ts) t0 from public.puzzle_events where platform = 'android' and app_version is not null group by 1
), i as (
  select install_id, min(ts) f, max(ts) l, (array_agg(app_version order by ts))[1] av
    from public.puzzle_events where platform = 'android' group by 1
), burst as (
  select i.install_id from i join v on v.app_version = i.av
   where i.f between v.t0 and v.t0 + interval '1 hour' and i.l < i.f + interval '2 hours'
)
update public.puzzle_events e set robot_suspect = true
  from burst b
 where e.install_id = b.install_id and e.platform = 'android' and e.device_model is null and e.robot_suspect is null
   and e.ts < timestamptz '2026-12-25 21:00:00+00';

-- Events from people: no robots, Test Lab traffic, test devices or debug builds. Rows with null fields (web, older apps) stay in.
-- security_invoker: runs with the caller's rights, so RLS on puzzle_events still applies (anon/authenticated get nothing).
create or replace view public.puzzle_events_real with (security_invoker = on) as
select * from public.puzzle_events
where coalesce(robot_suspect, false) = false
  and coalesce(prtest, false) = false
  and coalesce(is_test_lab, false) = false
  and coalesce(is_test_device, false) = false
  and coalesce(traffic, '') <> 'testlab'
  and not coalesce(lower(btrim(device_model)) ~ '(^| )(hry-lx1t|a0001)$'
      or lower(btrim(device_model)) ~ '(^| )(sdk_gphone|generic|qemu)'
      or lower(btrim(device_model)) ~ 'emulator|android sdk built for|goldfish|ranchu'
      or (sdk_int = 30 and lower(btrim(device_model)) ~ '(^| )(oneplus8pro|in2025|in2023)$')
      or (sdk_int in (30, 33, 35) and lower(btrim(device_model)) ~ '(^| )pixel 8 pro$'), false);
revoke all on public.puzzle_events_real from anon, authenticated, public;
grant select on public.puzzle_events_real to service_role;
comment on view public.puzzle_events_real is 'puzzle_events without robots, Test Lab traffic, test devices, debug builds and release-burst installs (2026-12-25).';
notify pgrst, 'reload schema';
