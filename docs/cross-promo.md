# "More from us": cross-promotion of our other apps (Android)

Status: shipped DISABLED. Nothing is drawn, fetched-for-display or sent until the server file says `"enabled": true` and at least one promo is `"status": "live"`.

## What it is

- Settings: a "More from us" section listing the live promos (title and one line each, a plain link to the Play listing). Not shown at all when there is nothing to list.
- Result screen (after a solved puzzle): at most one gated card, last on the screen, with its own label ("More from us") and an X.
- Never during a puzzle, never in the first sessions or days, never offline, never for subscribers, never on short screens (under 480 dp), never together with the reminder offer or the account nudge.

## Where the switch lives

Static file, same pattern as `app-flags.json`: `web/frontend/public/app-promos.json`, served as https://puzzleverseai.com/app-promos.json. The app fetches it at most every 12 h (background thread, first foreground of a process) and caches it. All text comes from this file; the app only has the neutral labels "More from us" and "Dismiss".

Fail-closed rules (the app shows nothing when): the file is missing or not valid schema-1 JSON (the site currently answers an unknown path with its HTML page, which is "not valid"); `enabled` is not exactly `true`; the last successful fetch is older than `max_age_days` (default 7, max 14); the app build is older than `min_app_version`; the device is offline.

## Turn it on

1. Deploy the backend change first (`web/backend`, allows the `promo_*` event types). Until then the server rejects a whole event batch that contains an unknown type.
2. Confirm in Play Console (App content, Target audience and content) that no under-13 age group is selected, and re-read Data safety (App interactions for Analytics).
3. Edit `web/frontend/public/app-promos.json`: set `"enabled": true`, add promos (ready entries: `~/Documents/reports/riddleverse-crosspromo-1206/card-wording-DRAFT.md`, texts need the owner's exact OK), set `"status": "live"` per promo, check `start` / `end`.
4. Deploy `web/` (Fly app `quiz-web-frontend`). Phones pick it up within 12 h of their next app open.

## Kill it

Set `"enabled": false` (or one promo `"status": "paused"`) in the same file and deploy `web/`. Effective on each phone at its next refresh (at most 12 h after an app open, plus the Fly wake time). If the fetch fails the phone keeps its last copy until it ages out (`max_age_days`). Deleting the file also turns it off (the 404/HTML page is "not valid").

## Rules enforced on the device (CrossPromoRules.kt, unit-tested)

Floors the file cannot loosen: 3 sessions, 3 days since install, 1 card per local day, at most 5 impressions per promo, 7-day cooldown, 14-day dismiss window, 30-day global backoff. Defaults: 4 sessions, 3 days, 3 impressions per promo 14 days apart, dismiss hides that promo for 30 days, two dismissals silence all promos for 60 days, a tap hides that promo's card for good. A promo needs text in the app's current language (no fallback to English text on a non-English UI), a `start` date (required), optional `end`, and `device_languages` (empty = any language that has text).

## Events and links

`promo_shown`, `promo_tap`, `promo_dismiss` go to `puzzle_events` (puzzle_type `app`, Android only, anonymous install id, no account) with `channel` = `<promo id>_<surface>` (e.g. `vb1_result`, `vb1_settings`). Settings impressions are counted once per promo per local day.

Links: `https://play.google.com/store/apps/details?id=<pkg>&referrer=<url-encoded utm>&utm_source=riddleverse&utm_medium=house_promo&utm_campaign=<id>&utm_content=<surface>` opened with `setPackage("com.android.vending")`, plain browser fallback. Lower-case values only, no install id or advertising id.

## Not done on purpose

No "is the other app installed" check (would need a `<queries>` entry per package), no push, no Home banner, no region targeting, no config-error event.
