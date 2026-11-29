# Share loop for created games

How a game made in the app is shared, what the person who receives the link sees, and how it is measured. Everything described
as "new" is behind a flag that is OFF by default; with the flags off the behaviour is the same as before this change.

## The flow

1. The creator finishes a game (the "game ready" card in the Create tab). With `SHARE_LOOP_ENABLED` (Android build flag) there is a
   Share button that opens the share sheet with `https://puzzleverseai.com/play/<game id>?src=share&utm_source=<channel>&utm_medium=app_share&utm_campaign=custom`
   (`ShareLinks.createdGameUrl`). The game browser already shared the same link shape.
2. Someone taps the link.
   - App installed: Android App Links open the app and the game (`DeepLinkRouter`), unchanged.
   - No app: the server answers `/play/<id>?src=share`. With `SHARE_PAGE_ENABLED=true` that is the share page
     (`services/sharePage.js`): title, the creator's description, a thumbnail or a generated tile, Open Graph and Twitter tags (so a
     WhatsApp, Telegram or Slack preview card shows), **Play now** (opens the game itself, no login), **Get RiddleVerse on Google Play**
     and **Report this game**. The page has no scripts and is `noindex`.
   - Link preview bots get the same HTML (that is what makes the card) and are not counted.
3. Play now goes to `/play/<id>?play=1&src=share&...`, the game page that already existed. With `GAME_END_CTA_ENABLED=true` the
   end-of-game overlay for these visitors offers Play again (free reload), Play another game (`/play`, the free web catalogue),
   Create your own game in the app (the counted Play install link) and Report this game. Before, it offered a coin-priced Play Again and
   a Back to Home link, both `riddleverse://` links that do nothing for someone without the app. The app's own Custom Tab
   (`platform=session`) keeps the old overlay.
4. The install button is `/api/share/install?g=<id>&c=<channel>&from=page|end`. It counts the tap and redirects (302) to
   Google Play with `referrer=utm_source%3Drv_share%26utm_medium%3D<channel>%26utm_campaign%3Dcustom_game%26utm_content%3D<id>`.
5. On the new install, with `SHARE_LOOP_ENABLED`, the app reads the Play install referrer once (first 2 days after install), and if it is
   a share link reports `install_referrer` with the channel (not the game id). Joined to the funnel's `first_open` on `install_id` that
   is a referrer-attributed first open.

## Flags

| Flag | Where | Default | Effect |
|---|---|---|---|
| `SHARE_PAGE_ENABLED` | backend env | off | share page, `/api/share/install`, `/api/share/report`, `share_open` / `share_play_started` / `share_install_click` / `share_report` events |
| `GAME_END_CTA_ENABLED` | backend env | off | web end-of-game overlay with the call to action (independent of the page flag) |
| `SHARE_REPORT_EMAIL` | backend env | unset | when set to an address, the report link opens a prefilled email to it; when unset it shows a confirmation page and only the count records the report |
| `SHARE_LOOP_ENABLED` | Android `BuildConfig` | false | Share button on the creator card, install referrer reading. Needs a release to turn on |

## Events (`puzzle_events`, aggregate only)

No user id, no IP, no user agent, no query string beyond a short channel label; server-written rows use `install_id = 'server'`.
Crawlers, link-preview fetchers, Global Privacy Control and Do Not Track requests are not counted.

| event | written by | meaning |
|---|---|---|
| `share_sent` | app (existing) | the share sheet was opened; `channel` telegram / whatsapp / other |
| `share_open` | server (existing name) | the share page was opened (this is the "share_opened" of the plan) |
| `share_play_started` | server | Play now was tapped (the game request that follows) |
| `share_install_click` | server redirect | the Play install link was tapped (`from` is not stored) |
| `share_report` | server | the report link was tapped |
| `install_referrer` | app | the first launch carried a share referrer; `puzzle_type = 'app'`, `channel` = share channel |

The server rejects `share_open`, `share_play_started`, `share_install_click` and `share_report` from clients, so the numbers cannot be
inflated from outside.

```sql
-- share funnel by channel, last 30 days (server rows have ts but no event_ts)
select coalesce(channel, 'none') as channel,
  count(*) filter (where event_type = 'share_sent')          as share_sent,
  count(*) filter (where event_type = 'share_open')          as share_open,
  count(*) filter (where event_type = 'share_play_started')  as play_started,
  count(*) filter (where event_type = 'share_install_click') as install_click,
  count(*) filter (where event_type = 'share_report')        as reports
from public.puzzle_events
where event_type in ('share_sent','share_open','share_play_started','share_install_click','share_report')
  and ts >= now() - interval '30 days'
group by 1 order by 2 desc;

-- new installs attributed to a share link (first_open joined to install_referrer on install_id)
with fo as (select install_id from public.puzzle_events
            where event_type = 'funnel' and funnel_step = 'first_open' and ts >= now() - interval '30 days' group by 1),
     ref as (select install_id, (array_agg(channel order by ts))[1] as channel from public.puzzle_events
             where event_type = 'install_referrer' and ts >= now() - interval '30 days' group by 1)
select (select count(*) from fo) as new_installs, ref.channel, count(*) as installs_from_share
from fo join ref using (install_id) group by ref.channel;
```

## Thumbnails: the placeholder problem

98 of the 174 stored game thumbnails (everything written by the 2026-04-01 backfill) are one byte-identical 9,266-byte JPEG (ETag
`a466fb8d7d8be6a38213744e02441c71`). It is not a screenshot that varies per game, so it is almost certainly a blank or error capture;
it was found from storage metadata only and the image was not viewed. Thumbnails from the forge era (since 2026-06) vary in size,
so the capture service works today. The 1,105 identical 6,449-byte files in the bucket were written 2026-06-15 to 2026-07-24, the window of the retired watchdog
probe (a solid red square game), so they are probably its captures and not user games (not verified).

The share page therefore asks storage for the thumbnail's size and ETag with one HEAD request (cached 6 hours, never downloads the
image, only the project's own https storage path is requested) and uses the thumbnail only when it is a different file. For the
placeholder, an unknown answer, a missing thumbnail or a non-https URL the preview card uses the static brand image
(`/og/riddleverse-feature.jpg`) and the page shows a generated tile with the game's first letter. A per-game generated PNG with the
title would be nicer but needs fonts and a native image library in the production image; not done here.

The capture itself (`captureGameThumbnail`, a screenshot service on a separate host reached over plain http) is not changed. Known
problems with it, for whoever fixes it: no retry or backfill when it fails (1 of 37 forge games has none), the capture counts as a play
of the game, and the service is a single dependency.

## Moderation

Created games are public the moment they are saved and nothing reviews them (no profanity or safety check in `/generate` or `/save`).
Sharing puts that content in front of people who never opened the app, under the app's name. This change adds only a report link
(counted, and optionally emailed). It does not moderate. Recommended minimum before turning `SHARE_PAGE_ENABLED` on for real traffic:

1. Alert on any `share_report` (one row is enough at this volume).
2. A way to unpublish a game by id (set `status` to `draft`; the share page already refuses games whose status is not `published`).
3. A text check on the title and description before they appear on a share page (the page escapes them but does not judge them).
