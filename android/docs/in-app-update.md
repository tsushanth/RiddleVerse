# Play in-app update prompt

Optional prompt that lets a player on an older build update without leaving the app. Uses Google Play's in-app updates API
(`com.google.android.play:app-update`). No new permission. OFF by default.

## Switch

Remote flag file `web/frontend/public/app-flags.json` (served from puzzleverseai.com, read at most every 12 hours):

- `"in_app_update": true` turns the prompt on. Missing, false, unreadable or any other value means off, and while off the app never calls Play.

Only Play's flexible flow is used. There is no "critical" switch and no immediate (blocking) flow; the earlier `update_critical_min_version` key is gone and would be ignored if present.

## When it can appear

Only at a calm moment: a puzzle ended and the player is back on Home (`PuzzleEvents.puzzleFinished` marks it, `HomeActivity.onResume` takes it up). Rules in `InAppUpdateRules`:

| Rule | Value |
|---|---|
| Not on first launch | at least 2 separate local days opened AND at least 24 hours since this build first ran |
| Spacing | at most once per 7 days (starts when the dialog is requested, so a dismissal also waits 7 days) |
| Cap | at most 3 times per available versionCode |
| Release settling | not until the version has been available 2 days (Play auto-update goes first) |
| Restart offer | after a flexible download finished: one small dialog (Restart / Later), at most once a day, 3 times per version |

Play shows its own consent dialog and downloads nothing unless the player taps Update. Declining just waits out the spacing.

If the app is killed while Play's dialog is open, the version the dialog was for is kept on the device (`upd_pending_version`), so the player's answer is still reported when it reaches the restarted app. One answer is reported once. An update that lands without the answer ever reaching the app (for example Play's own auto-update later) is not counted as an acceptance.

The screen that opens the dialog is held only through weak references and is dropped when it is destroyed (`UpdateHostHolder`), so a closed Home screen is never kept alive by this feature.

## Events (aggregate, anonymous, each once per install)

`update_prompt_shown` (Play's dialog opened), `update_accepted` (player tapped Update), `update_completed` (first run of a build at or above the accepted version). They are funnel steps and need the three names in the server allow-list (`FUNNEL_STEPS` in `web/backend/services/puzzleMonitoring.js`). The server answers 400 for a whole batch that holds an unknown name, which would also lose the other events sent in that batch, so the allow-list change must be deployed before `in_app_update` is turned on. While the flag is off no update event is ever sent.

## Reach

Only builds that contain this code can show the prompt, so it cannot help the players still on older builds. It helps from the build after 188 onward.

## Not covered by unit tests

The Play dialog itself. Test with internal app sharing or an internal test track build that is older than a newer uploaded build, on a device with Play.
