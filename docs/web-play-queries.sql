-- RiddleVerse public /play page measurement (read-only). Run in the RiddleVerse Supabase project
-- (uujjodxicvifmiwlimob) SQL editor / service role, AFTER the backend that accepts the web_play_* event types is deployed
-- (no migration needed: it reuses public.puzzle_events) and the web build that sends them is live.
--
-- Rows: event_type in (web_play_view, web_play_start, web_play_complete, web_play_cta), platform = 'web',
-- puzzle_type = the game slug (the Play button link carries utm_campaign = the same slug, see web/frontend/src/utils/playLinks.js),
-- install_id = random per-browser id (localStorage key rv_play_vid, NOT the signed-in app's id), session_id = random per page load,
-- user_id is always null. Visitors with Global Privacy Control / Do Not Track send nothing, so these are lower bounds.
-- Caveats: (a) a CTA click is not an install; join to Play Console (campaign = slug) for installs. (b) start = first
-- pointer/key interaction inside the game box. (c) the unauthenticated ingest endpoint is rate-limited, not bot-proof.
-- (d) puzzle_monitoring_summary().activeInstalls also counts these visitors when platform is web or all.

-- 1) Per slug per day: views, starts, completes, CTA clicks, plus distinct browsers (last 30 days, UTC).
select (ts at time zone 'UTC')::date                                   as day,
       puzzle_type                                                      as slug,
       count(*) filter (where event_type = 'web_play_view')            as views,
       count(*) filter (where event_type = 'web_play_start')           as starts,
       count(*) filter (where event_type = 'web_play_complete')        as completes,
       count(*) filter (where event_type = 'web_play_cta')             as cta_clicks,
       count(distinct install_id)                                       as browsers
from public.puzzle_events
where event_type in ('web_play_view', 'web_play_start', 'web_play_complete', 'web_play_cta')
  and ts >= now() - interval '30 days'
group by 1, 2
order by 1 desc, cta_clicks desc, views desc;

-- 2) Which pages bring Play clicks: per slug over 30 days, with rates (distinct page loads = session_id).
select puzzle_type as slug,
       count(distinct session_id) filter (where event_type = 'web_play_view')     as page_loads,
       count(distinct session_id) filter (where event_type = 'web_play_start')    as played,
       count(distinct session_id) filter (where event_type = 'web_play_complete') as solved,
       count(distinct session_id) filter (where event_type = 'web_play_cta')      as clicked_play,
       round(100.0 * count(distinct session_id) filter (where event_type = 'web_play_cta')
             / nullif(count(distinct session_id) filter (where event_type = 'web_play_view'), 0), 1) as cta_pct_of_loads
from public.puzzle_events
where event_type in ('web_play_view', 'web_play_start', 'web_play_complete', 'web_play_cta')
  and ts >= now() - interval '30 days'
group by 1
order by clicked_play desc, page_loads desc;

-- 3) Median seconds from first interaction to a solve, per slug (complete rows only).
select puzzle_type as slug, count(*) as solves,
       round((percentile_cont(0.5) within group (order by duration_ms) / 1000.0)::numeric, 1) as median_seconds
from public.puzzle_events
where event_type = 'web_play_complete' and duration_ms is not null and ts >= now() - interval '30 days'
group by 1 order by solves desc;

-- 4) Do players click more than lookers? CTA rate for page loads with a start vs without (30 days).
with s as (
  select session_id,
         bool_or(event_type = 'web_play_start') as played,
         bool_or(event_type = 'web_play_cta')   as clicked
  from public.puzzle_events
  where event_type in ('web_play_view', 'web_play_start', 'web_play_cta') and session_id is not null
    and ts >= now() - interval '30 days'
  group by session_id
)
select played, count(*) as page_loads, count(*) filter (where clicked) as clicked_play,
       round(100.0 * count(*) filter (where clicked) / count(*), 1) as cta_pct
from s group by played order by played;

-- ===== PLAY_SEO_V2 (index and daily pages measured; Play link carries the referrer parameter) =====
-- With the backend flag PLAY_SEO_V2=1 the /play and /play/daily pages also send web_play_view and web_play_cta (puzzle_type 'index'
-- and 'daily'). The server-side hit recorder (event_type 'web_play_hit', one row per non-bot page open, no cookies, honours GPC/DNT)
-- counts arrivals even when the page script never runs. Rows from before the flag was switched on have no index/daily views.
-- Two things to know when reading the numbers: (a) the Play button click also still sends the Firebase Analytics event
-- play_page_cta_click, which does not look at Global Privacy Control or Do Not Track (it did not before this flag either); only the
-- web_play_* events in puzzle_events are silent under GPC/DNT. (b) The browser side switches to the v2 behaviour only when the page
-- was server-rendered by the backend with the flag on (it reads the rv-play-seo meta tag); a visitor who lands on another page and
-- then moves to /play without a full page load gets the old behaviour, so those visits are missing from the v2 events.

-- 5) Weekly funnel over every page: server-side arrivals, in-page views, played, solved, Play clicks. Run weekly for four weeks.
select date_trunc('week', ts)::date                                      as week,
       count(*) filter (where event_type = 'web_play_hit')               as arrivals_server_side,
       count(*) filter (where event_type = 'share_open')                 as arrivals_from_shared_links,
       count(*) filter (where event_type = 'web_play_view')              as page_views,
       count(*) filter (where event_type = 'web_play_start')             as starts,
       count(*) filter (where event_type = 'web_play_complete')          as completes,
       count(*) filter (where event_type = 'web_play_cta')               as play_clicks
from public.puzzle_events
where event_type in ('web_play_hit', 'share_open', 'web_play_view', 'web_play_start', 'web_play_complete', 'web_play_cta')
  and platform = 'web' and ts >= now() - interval '90 days'
group by 1 order by 1 desc;

-- 6) Which entry pages get arrivals and Play clicks (slug 'index' = /play, 'daily' = /play/daily). Search arrivals show up as
--    web_play_hit rows on game pages that were never linked from the app or a share (channel is null).
select puzzle_type as page,
       count(*) filter (where event_type = 'web_play_hit' and channel is null)  as arrivals_unlabelled,
       count(*) filter (where event_type = 'web_play_hit' and channel is not null) as arrivals_labelled_channel,
       count(*) filter (where event_type = 'web_play_cta')                       as play_clicks
from public.puzzle_events
where event_type in ('web_play_hit', 'web_play_cta') and platform = 'web' and ts >= now() - interval '28 days'
group by 1 order by arrivals_unlabelled desc, play_clicks desc;
