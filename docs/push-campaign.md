# Staged push campaign

Code: `web/backend/services/pushCampaign.js`, `web/backend/routes/pushCampaign.routes.js`. Supabase and FCM only.
Everything is off until a person turns it on; merging this changes no behaviour.

## What it does

A campaign is one approved text sent to Android devices in waves, with a fixed share of devices held out (assigned but never
sent to) so the effect on opens and sessions can be measured.

- Audience: Android, active token, token refreshed within `PUSH_CAMPAIGN_FRESH_DAYS` (default 30; waves 1 and 2) or
  `PUSH_CAMPAIGN_WAVE3_MAX_AGE_DAYS` (default 90, at most 730; wave 3), freshest first, not opted out (`user_notification_preferences`
  `daily_notifications` or `puzzle_reminders` false; devices whose app reported that the system will not show its
  notifications are left out too), one device per token and per install id, never the same device twice.
- Hold-out: 10 percent (`PUSH_CAMPAIGN_HOLDOUT_PCT`, never below 10), chosen by a hash of campaign id and token hash, so it is
  stable and cannot be influenced by the send order.
- Waves: 1 = `PUSH_CAMPAIGN_WAVE1_SIZE` devices (default and maximum 500), 2 = `PUSH_CAMPAIGN_WAVE2_SIZE` (default and
  maximum 2000), 3 = everyone left. Sizes count hold-out devices too. A wave starts only `PUSH_CAMPAIGN_SOAK_HOURS` (default
  24) after the previous wave's last send. Waves 2 and 3 never start unless wave 1 went out (an empty wave 1 answers
  `audience_empty`, it does not fall through to wave 3), and each starts only if the wave before it was healthy: the same stop
  rules are applied to that wave with a small minimum sample (20 sends, or all of them when fewer), and a wave in which fewer
  than half of the claimed devices were confirmed delivered also blocks the next one (`canary_delivery_low`). A failed batch is
  never retried automatically (a retry could send a device twice); it counts against the next wave's gate instead.
- Hard daily cap: `PUSH_CAMPAIGN_DAILY_CAP` real sends per UTC day (default 500, absolute maximum 5000). A wave larger than the
  cap continues on the next tick after midnight UTC.
- Send: firebase-admin 13 `sendEachForMulticast`, 500 tokens per call, one text per language (a device whose language has no text
  gets English). `sendMulticast` does not exist in firebase-admin 13.
- A pause (set `status` back to `draft`) takes effect before the next 500-device chunk of a running tick, and a tick never
  overwrites a pause: its `running` and `done` updates only apply while the status is `approved` or `running`.
- Automatic stop (the campaign row becomes `stopped`, the failure reporter emails, later ticks send nothing). Checked after
  every 500-device chunk, on the whole campaign and on the latest wave:
  - send error rate: errors other than a dead token are at least 5 percent of sends (at least 50 sends);
  - project or credential mismatch: at least 3 such errors and at least 10 percent;
  - uninstall spike: at least 5 percent of devices whose token was refreshed within 7 days answer "token not registered"
    (at least 30 such sends);
  - stale audience (waves 1 and 2 only; in wave 3, old tokens answering "not registered" is expected clean-up): at least 25
    percent of sends answer "token not registered" (at least 50 sends).
- A device whose push token rotated mid-campaign (same install id, new token) is not assigned or sent a second time, and
  a hold-out device stays out: the audience drops any install id that already has a row in the send log, inactive token rows
  included. Old-build tokens carry no install id and cannot be protected this way.
- The send carries `android.notification.tag` = the campaign id, so a duplicate delivery from an SDK-level retry replaces the first
  on the screen (FCM has no idempotency key).
- Dead tokens (`registration-token-not-registered`, `invalid-registration-token`) are set inactive right after the send.
- Logging: one row per device in `push_campaign_sends` with the SHA-256 of the token, wave, arm, status, FCM error code,
  freshness bucket and language. No token, no address.

## Switches (all default off or closed)

| Variable | Meaning |
|---|---|
| `PUSH_CAMPAIGN_ENABLED=true` | allows ticks to send |
| `PUSH_CAMPAIGN_KILL` | stops all sending at once; wins over the line above. Fails closed: any value except empty, `false`, `0`, `no` or `off` (so `yes`, `on`, `true`, `1` all kill) |
| `PUSH_CAMPAIGN_ID` | the campaign this deployment may send (`[a-z0-9_]`, at most 24 characters) |
| `PUSH_CAMPAIGN_TICK_SECRET` | the secret the scheduler sends in `x-push-campaign-secret`; unset = the endpoint is closed |
| `PUSH_TOKEN_VALIDATE_ENABLED=true` | lets the token validation task deactivate dead tokens (it only counts otherwise). The validate task itself is validate-only (nothing is delivered) and is not stopped by the kill switch or the enable flag |

Even with the switches on, nothing is sent until the `push_campaigns` row has status `approved`, an English text and a deep link.
The text is never in the code.

## Applying the migrations (by hand, when the campaign is approved)

`web/backend/supabase/migrations/20261129130000_push_campaigns.sql` (three tables and the outcome function) and
`20261129130100_push_token_device_fields.sql` (install id and notification state on tokens). Each has a `.rollback.sql`. Apply them in
either order: the campaign migration adds `install_id` itself (idempotently) because its outcome function reads it, and both files can be
re-applied. The backend works without the new token columns; without the install id devices cannot be matched to opens, so opens and sessions are not measurable.

## Approving a campaign

```sql
insert into push_campaigns (id, status, deep_link, texts, approved_at)
values ('c_<short>', 'approved', 'daily',   -- or 'newest_game'
        '{"en": {"title": "<approved title>", "body": "<approved body>"}}'::jsonb, now());
```

Title at most 65 characters, body at most 240. Set `status` back to `draft` to pause without the kill switch.

## Dry run (counts only, writes nothing, sends nothing)

`PUSH_CAMPAIGN_ID=c_<short> node web/backend/scripts/pushCampaignDryRun.js`, or
`POST /api/push-campaign/tick` with body `{"dryRun": true}` and the secret header. It prints the exact audience for waves 1 and 2,
the hold-out split, the size of each wave, days to finish at the daily cap, token freshness, and how many tokens registered in the
last 1, 7 and 30 days (a registration count that drops to zero is the signal that the app can no longer register tokens).

## Running ticks without a machine being awake

The tick is an HTTP call, so the request wakes a stopped Fly machine. Use any external scheduler (nothing is created by this
change): `POST https://<app host>/api/push-campaign/tick` with header `x-push-campaign-secret: <secret>` and an empty JSON body, every
15 to 60 minutes. Ticks are idempotent: each device has a unique row per campaign written before the send, so repeated or
concurrent ticks never send twice, and a crash can only lose a send. A tick answers with a summary (`wave`, `sent`, `failed`,
`holdout`, `cleaned`, `errorCodes`, `stopped`) or `skipped` and the reason (`disabled`, `killed`, `not_approved`, `wave_soaking`,
`daily_cap_reached`, `audience_exhausted`, `audience_empty`, `canary_no_sends`, ...). Rate limit: 30 requests a minute with the secret; requests without it get 401 and are throttled separately per client (30 a minute, then 429), so they cannot use up the scheduler's allowance. A tick whose results could not be written answers `resultWriteFailed: true` and reports it; the devices stay `pending` (never re-sent).

## Results

`push_campaign_outcomes` (refreshed by every tick; `GET /api/push-campaign/outcomes?campaign=<id>`) has per arm: assigned, sent,
failed, stale, joinable devices, devices that opened the push (`push_opened` with the campaign id in `channel`) and devices that
opened the app (`app_open`) within 24 hours of being assigned. Only devices whose app registered an install id are joinable
(Android builds that include this change); the campaign arm and the hold-out are compared on those devices only.

The outcomes response also has `stalePending`: devices claimed more than an hour ago whose result was never recorded (a crashed
tick or a failed result write). Anything above zero deserves a look before the next wave.

Registration note: `installId` and `notificationsEnabled` come from the app's unauthenticated registration call, so a caller can
claim another device's install id (the first row per install wins in the audience) or mark its own token notifications-off. Low
impact, and the same trust level as the rest of that endpoint.

## Related existing behaviour (unchanged)

The in-process 18:00 UTC new-game digest (`services/remixDigestService.js`) is separate and untouched: it targets the first 1,000
active tokens in no order, ignores opt-outs, sends English only with no deep link, and runs only if a machine is awake at that
minute. Deactivating dead tokens (validation above) also shrinks the audience the digest draws its first 1,000 tokens from.

## Token validation (what is really reachable)

A token's `last_used` is when the app last registered it, not whether it still works, and registration was not reaching the
server for months, so the age of a token is only an upper bound on how stale it is. `POST /api/push-campaign/tick` with
`{"task": "validate"}` asks FCM, in validate-only mode (nothing is delivered, no text is involved), which of the active Android
tokens older than `PUSH_CAMPAIGN_FRESH_DAYS` are dead, and answers `{checked, live, dead, other}`: the live share of the old
tokens is the true size of the audience that waves 3 could reach. With `PUSH_TOKEN_VALIDATE_ENABLED=true` and
`{"task": "validate", "deactivate": true}` exactly the dead ones are set inactive. At most 5000 tokens per call; unexpected or
transient answers change nothing.
