# Install referrer: one event, one reader, one label scheme

This file is the single description of how an install is attributed to where the Play link came from. Several features put a
`referrer=` parameter on a Google Play link (the web `/play` pages, the shared-game page, a future invite link); exactly one piece of
code reads it back on the phone. Read this before adding a producer or a label.

## The event

| Part | Value |
|------|-------|
| Event | `install_referrer` in `puzzle_events` (one name, one meaning) |
| `puzzle_type` | `app` (install-level, no puzzle) |
| `channel` | ONE label from the table below. Nothing else is stored: no raw referrer, no invite code, no game id, no URL |
| Sent by | the Android app only (the server rejects it from `platform = web`), at most once per install |
| Reader | `android/app/src/main/java/com/kreativekoala/riddleverse/referrer/InstallReferrer.kt` (`InstallReferrerParser.sourceOf`). It is the only code that reads the Play Install Referrer |
| Switch | remote flag `install_referrer_read` in `web/frontend/public/app-flags.json`, committed `false` |
| Server allow-list | `INSTALL_REFERRER_LABELS` in `web/backend/services/puzzleMonitoring.js`. A value outside the set is stored as `other` |
| Read side | the `referrer_cohorts` view (`web/backend/supabase/migrations/20261129120000_referrer_cohorts.sql`), grouped by `referrer_source` = this label |

Producers do NOT send this event. A feature that creates links only builds the `referrer=` value (below) and, if it wants a click
count, counts the click on its own server redirect under its own event name (the shared-game page does that with
`share_install_click`). Two producers of `install_referrer` is the mistake this file exists to prevent.

## Labels

`sourceOf` looks at the decoded `key=value` pairs (keys and values lower-cased, first duplicate wins) and returns the first rule that matches:

| Order | Rule | Label | Produced by |
|-------|------|-------|-------------|
| 1 | `utm_source=rv_share` | `share` | the shared-game page's "Get RiddleVerse on Google Play" link |
| 2 | `utm_medium=invite` | `invite` | reserved (an invite link); nothing produces it yet. A bare `ref=` parameter is NOT an invite |
| 3 | `utm_source=share` or `src=share` | `share` | reserved / older share-link shapes |
| 4 | a `gclid` parameter, or `utm_medium=cpc` | `ads` | paid campaigns |
| 5 | `utm_source=web` | `web` | the web `/play` pages (`utm_source=web&utm_medium=play_page&utm_campaign=<game or daily or index>`) |
| 6 | `utm_source=google-play` and `utm_medium=organic` | `organic` | Play's own value for a store-search or browse install |
| 7 | `utm_source=(not set)` and `utm_medium=(not set)` | `none` | Play had no campaign data for the install (this reading is not verified on a device) |
| 8 | anything else, including a value longer than 1024 characters | `other` | newsletters, partners, garbage |
| - | missing, empty or blank string | `none` | no referrer at all |

Not in the label: the share channel (`telegram`, `whatsapp`, ...) and the game id that the shared-game link also carries. They are
read and dropped on the phone. How many shared-link visitors went on to the store, per channel, is the server's
`share_install_click` count; installs per share channel are not measured.

Decoding: Play normally hands back the `referrer` value decoded once. A value with no `=` in it is treated as encoded one or two
times too many and decoded (at most twice) before it is split. Keys and values are decoded after the split.

## The shared cases (what keeps producers and reader from drifting)

`web/backend/test/fixtures/install-referrer-labels.json` holds the label list and one case per rule: the referrer string as Play
returns it, and the label it must get. The file is byte-identical in every branch that carries it, and three tests read it:

1. Android `InstallReferrerTest`: every case must get its label from `InstallReferrerParser.sourceOf`, the label set must equal the
   fixture's, and every label must have a case.
2. Backend `puzzleMonitoring.test.js`: `INSTALL_REFERRER_LABELS` must equal the fixture's labels, each label must pass
   `validatePayload` unchanged, and this document must mention each label.
3. Backend `sharePage.test.js` (the shared-game page; present once that page is merged): the `referrer=` value the page's Play link carries, for every `share_page` case in
   the fixture, must equal that case's string byte for byte (after Play's one decoding), and the label for those cases must be `share`.

So changing the shared-game link without changing the fixture fails the backend test; changing the fixture without changing the
reader fails the Android test. The web `/play` pages' link builder (`web_play_page` cases) is covered the same way only once the
branch that builds it carries a test against the fixture.

## Adding or changing a label or a producer

1. Edit the fixture (a new case, and the label in `labels`), this document, `InstallReferrerParser` and `INSTALL_REFERRER_LABELS` in one change.
2. Deploy the backend before any app build that can send the label (an unknown label is stored as `other`, so an early app is wrong, not rejected).
3. A producer adds a case with `producer` and `args` so its own test can rebuild the string.

## Not verified

This was built and tested without installing from Google Play. Not verified: that Play returns the `referrer` value to the app as
described (including the exact form of a missing referrer, and `(not set)`), the Play length limit for the `referrer` value, and
the behaviour of the Install Referrer API on a device. The Android tests exercise the parser on strings, not the Play service.
