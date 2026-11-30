# Staged push campaigns: Android client

The app side of the server's staged push campaign (`docs/push-campaign.md`, `web/backend/services/pushCampaign.js`). Everything here is
OFF until a remote switch is turned on. With both switches off the app behaves exactly as it did before this change.

## Switches

Read from `web/frontend/public/app-flags.json` (served from puzzleverseai.com) by the download the app already makes for the supporter
offer (`Supporter.refresh`, at most every 12 hours). No request, thread or timer of its own. Only the JSON value `true` counts; a missing key,
`false`, a string, or an unreadable file is off. A failed download keeps the last value; a file that is not the flag file switches it off.

| Key | Default | What it does |
|---|---|---|
| `push_campaign` | off | The whole client side: token registration also says whether the system shows our notifications and is sent again from Home at most every 12 hours per process; a push with `type = campaign` is counted (`push_received`, app in the foreground) and its tap is counted (`push_opened`) and opens the daily puzzle or the newest community game. |
| `push_campaign_install_id` | off | Only counts while `push_campaign` is on. Also sends the anonymous analytics install id together with the push token. See Privacy. |

Pulling `push_campaign` back to false removes the stored value on the next flag download.

## Flag off: what does not happen (pinned by `PushCampaignOffTest`)

- Nothing is written (the `push_campaign_v1` preferences file is not even created), no event is made, no registration is started or changed.
- The token registration body is the old one: `userEmail`, `userId`, `fcmToken`, `platform`, `language` (and `serverDailyReminder: false` once the reminder question is answered). No install id, no notification state, no timed refresh; the old "register when the account changed" rule is unchanged.
- A campaign push is shown like any other generic push, a tap on it is not read, `push_received` and `push_opened` are not made.
- The install id and the notification state are not even read (the lookups are lazy).
- `HomeActivity.onStart` calls one function that returns after a memory read.

## Privacy: the install id is a separate switch, off by default

The server stores the install id on the token row, next to the player's email address (`user_notification_tokens`: `user_email`, `install_id`).
That is what lets it join a campaign send to the opens and sessions of the same install, and so compare the hold-out. It also means
anyone with database access can join one email address to everything that install reported anonymously (puzzles played, sessions).
Before this change the app never sent it, and `docs/metrics.md` says events are anonymous with no email.

Decision taken in this PR (the safer default, for the owner to confirm): the id is NOT sent unless `push_campaign_install_id` is switched on, and
not at all when the player's analytics switch is off (`PuzzleEvents` `enabled`). With it off a campaign still sends, and the aggregate
`push_opened` / `push_received` counts per campaign id still arrive, but the server's `joinable` count is 0, so the hold-out comparison (opens and
sessions, campaign versus hold-out) cannot be measured. Turn it on only after the owner has decided this is acceptable and the privacy page
says so. Suggested wording for that page (not added here, because it needs the owner's approval): "If you turn on notifications, we may link
the anonymous usage statistics of this install to your account email so that we can tell whether a notification was useful."

Not solved by this PR: an id that was sent once stays in the row; turning the switch off stops new sends but does not clear it (the server
ignores an empty id). Hashing the id on the device would not help: the server joins to the events table by the raw id, and whoever holds both tables can hash.

## The push token is not logged

No log line prints the push token, in full or in part (`PushTokenNotLoggedTest` scans the sources). This PR changes `MyFirebaseMessagingService.kt`,
`MyApplication.kt` and `FCMTokenManager.kt` for that. The `MyApplication.kt` change is identical to PR #149's, so the two merge in any order.

## Order of work before turning it on

1. The server (PR #125, merged, flags off) must be deployed with its migrations applied (`20261129130050_push_campaigns.sql`, `20261129130100_push_token_device_fields.sql`). Until then the server does not know `push_received` and `push_opened`; it answers 400 for a WHOLE batch that holds an unknown event name and the app drops that batch, so up to 50 other queued events are lost with it.
2. Release an app build that contains this code (nothing changes for players while the switches are off).
3. Only then set `push_campaign` to true in `app-flags.json` (in a share of installs first if wanted; the file is served to everyone, so it is all or nothing per file version).
4. `push_campaign_install_id` only after the privacy decision above.

## Contract with the server

`web/backend/test/androidPushContract.test.js` feeds what the real client produces (`web/backend/test/fixtures/android-push-client.json`, written by the Android test `PushContractTest`)
to the server's real event validation and registration route, and checks the server's push message against what the app reads
(`server-push-message.json`). To change the wire format: run `UPDATE_PUSH_CONTRACT=1 ./gradlew :app:testDebugUnitTest --tests '*PushContractTest'`, commit the fixture, run `npm test` in `web/backend`.

## Known limits

- `MainActivity` is `singleTop` without `onNewIntent`: a campaign tap while MainActivity is already in front does nothing.
- `push_received` counts a push that reached the running app even if the system then does not show it.
- A failed registration is retried on the next Home start with no backoff (flag on only).
- Not run on a device.
