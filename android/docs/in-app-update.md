# Play in-app update prompt

Optional prompt that lets a player on an older build update without leaving the app. Uses Google Play's in-app updates API
(`com.google.android.play:app-update`). No new permission. OFF by default.

## Switch

Remote flag file `web/frontend/public/app-flags.json` (served from puzzleverseai.com, read at most every 12 hours):

- `"in_app_update": true` turns the prompt on. Missing, false, unreadable or any other value means off, and while off the app never calls Play.
- `"update_critical_min_version": N` (versionCode, 0 = none). A player below N, when the available build is at least N, gets the immediate flow instead of the flexible one.

## When it can appear

Only at a calm moment: a puzzle ended and the player is back on Home (`PuzzleEvents.puzzleFinished` marks it, `HomeActivity.onResume` takes it up). Rules in `InAppUpdateRules`:

| Rule | Value |
|---|---|
| Not on first launch | at least 2 separate local days opened AND at least 24 hours since this build first ran |
| Spacing | at most once per 7 days (starts when the dialog is requested, so a dismissal also waits 7 days) |
| Cap | at most 3 times per available versionCode |
| Release settling | not until the version has been available 2 days (Play auto-update goes first) |
| Critical | immediate flow; still not on first launch, at most once a day, 5 times per version |
| Restart offer | after a flexible download finished: one small dialog (Restart / Later), at most once a day, 3 times per version |

Play shows its own consent dialog and downloads nothing unless the player taps Update. Declining just waits out the spacing.

## Events (aggregate, anonymous, each once per install)

`update_prompt_shown` (Play's dialog opened), `update_accepted` (player tapped Update), `update_completed` (first run of a build at or above the accepted version). They are funnel steps and need the three names in the server allow-list (`FUNNEL_STEPS` in `web/backend/services/puzzleMonitoring.js`); until then the server drops them and nothing breaks.

## Reach

Only builds that contain this code can show the prompt, so it cannot help the players still on older builds. It helps from the build after 188 onward.

## Not covered by unit tests

The Play dialog itself. Test with internal app sharing or an internal test track build that is older than a newer uploaded build, on a device with Play.
