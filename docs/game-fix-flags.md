# Game-fix flags (Android): remote switch, groups, measurement

This file is the same in the four branches that carry these flags (#130, #131, #132, #133). A flag whose code is not in your
checkout yet arrives with its own PR; the switch below is shared and arrives with whichever is merged first.

All five flags are off. Shipping this code changes nothing for players until a percent in `app-flags.json` is raised.

## The remote switch

`web/frontend/public/app-flags.json` has one number per flag, `<flag key>_percent`, 0 to 100:

| Flag key | Percent key | PR | What it changes |
|---|---|---|---|
| `result_telemetry` | `result_telemetry_percent` | #130 | result reported when the result card or dialog shows; background abandon after 45 s; mistakes, hints and moves on result and abandon events |
| `word_hive_gentle_goal` | `word_hive_gentle_goal_percent` | #131 | Word Hive: lower goal rank for Medium and Hard |
| `linkup_gentle_start` | `linkup_gentle_start_percent` | #131 | Linkup: until a first win, the easiest group is already found |
| `trail_first_run_hint` | `trail_first_run_hint_percent` | #132 | Trail: one-time how-to-play hint on the first board (not shown under TalkBack) |
| `grid_logic_solvable` | `grid_logic_solvable_percent` | #133 | Sudoku, Cage Math, Sign Grid, Binary Grid: boards that can be finished by deduction alone |

How it works (`GameFixRemote.kt`):

- No request, thread or timer of its own. `Supporter.refresh` already downloads `app-flags.json` (at most every 12 hours) and
  hands the body over (one added line in `Supporter.kt`). A failed download changes nothing.
- An install is in a share when `SHA-256("game_fix_v1:<flag key>:<install id>")`, first four bytes as an unsigned number,
  modulo 100, is below the percent. The same install always lands in the same place, raising the percent only adds installs,
  and each flag groups installs on its own. 100 is everyone, 0 (or no key) is nobody.
- A value is stored only when it differs from the default (off). With every percent at 0 nothing is written and the
  `game_fix_flags` file is not created. A switch is stored as `remote_<flag key>` = true; a value set by hand under the plain
  key (adb, for testing) is never touched by the remote switch. Lowering a percent turns the switch off at the next download.
- An install that has no install id yet is left alone for partial shares and is picked up by a later download.
- When it takes effect: the next launch for `result_telemetry` (read once at start), the next game screen for the others.
  Installs only learn of a change at the next download, so allow 12 hours plus the time to the next launch.
- To turn one on for 10 percent: set the number to 10 in `app-flags.json` and deploy the web files. To turn it off: set 0.
  Merging these PRs does not turn anything on.

Which group an install is in, on the server (matches the app; pinned by `GameFixRemoteTest.bucketIsStableAndPinned`):

```sql
select install_id,
       (('x' || encode(substring(sha256(convert_to('game_fix_v1:result_telemetry:' || install_id, 'UTF8')) from 1 for 4), 'hex'))::bit(32)::bigint) % 100 as bucket
from public.puzzle_events;   -- in the share when bucket < the percent; change the flag key for the other flags
```

No event carries the group, so measuring a flag means comparing installs by this bucket. The comparison is only as good as the
share of installs that already run a build with the switch.

## #130 result telemetry: what to know

- **Unflagged change (disclosed).** `PuzzleCompletionHandler` now sends the result event after
  `viewModel.handlePuzzleCompletion`, in a `finally`, and for a correct multiple-choice answer it sends the session gain
  instead of 0 (`ResultScore.forEvent`). So even with the flag off, `puzzle_events.score` for quizzes goes from always 0 to real
  values, and a result event is sent slightly later than before. Anything that reads quiz scores as 0 will see a step change at
  the release that carries this. No other field or event name changes.
- **Spatial losses.** The only spatial game with a loss dialog is Piece Pack ("No piece fits" / "Out of pieces"). Its buttons
  are Try again and Undo and the same puzzle goes on, so it is not a result and is not reported at dialog time (a fail
  reported there would be final and would hide a later win). Leaving from it is reported as an abandon, as before. Skip
  reports a loss through `onFinished`. Grid and classic loss dialogs do report when they appear.
- **Background abandon.** With the flag on, an app that stays in the background 45 s with a puzzle open sends one `abandon`
  (puzzles open less than 3 s are skipped). If the player comes back and finishes, the result keeps the same session id.
  Whether the 45 s task runs in a backgrounded process (Doze, the cached-app freezer) is not measured. To measure it, compare
  installs inside and outside the share:

```sql
with s as (
  select install_id, session_id, puzzle_type,
         bool_or(event_type = 'start') as started,
         bool_or(event_type in ('complete', 'fail')) as finished,
         bool_or(event_type = 'abandon') as abandoned
  from public.puzzle_events
  where ts >= now() - interval '14 days' and platform = 'android' and session_id is not null
  group by install_id, session_id, puzzle_type
), g as (
  select s.*, (('x' || encode(substring(sha256(convert_to('game_fix_v1:result_telemetry:' || install_id, 'UTF8')) from 1 for 4), 'hex'))::bit(32)::bigint) % 100 as bucket
  from s
)
select (bucket < 50) as in_share,          -- replace 50 with the live percent
       count(*) filter (where started) as starts,
       count(*) filter (where started and not finished and not abandoned) as start_with_no_result,
       count(*) filter (where started and finished) as finished,
       count(*) filter (where abandoned and finished) as abandon_then_finished
from g group by 1 order by 1;
```

  The gain is the drop in `start_with_no_result` for the share against the rest, with similar app versions. If it does not
  drop, the 45 s task is not running often enough to matter.
- **Abandon counts.** A session that was backgrounded and then finished has an `abandon` row and a `complete` or `fail` row.
  Migration `20261130120000_puzzle_summary_abandon_dedupe.sql` (in #130, under `web/backend/supabase/migrations/`; not applied; rollback file beside it) makes the admin summary
  count an abandon only when its session has no result row in the window. It changes one function body and nothing else. While
  the flag is off no session has both rows, so the numbers do not change. Apply it before turning the flag on.

## #131 Word Hive and Linkup gentler start: what to know

- Linkup tile text: on main a word wider than its tile is cut off at the tile edge. This PR shrinks the text until it fits, but
  only down to 10 sp; a word that still does not fit wraps onto more lines (up to three) instead of getting smaller. It applies
  with the flags off too (it is not behind a flag) and only acts on a tile that was being cut off; a word that fits is drawn
  exactly as before (15, 13 or 11 sp by length).
- With `word_hive_gentle_goal` on, Medium and Easy share the same goal rank (Solid); the two differ by puzzle size only.

## #132 Trail first-run hint: what to know

- The hint (ghost finger and "Drag your finger from dot 1 along the glow") is for touch play. It is not shown when TalkBack or
  another touch-exploration service is on, because those players use the square buttons instead of dragging, and the
  edge-gesture exclusion is skipped for them too. The state is read when the board opens.
- The "shown once" mark is kept in the `trail_first_run` preferences file, written when the first move is drawn. With the
  flag off that file is not read or written.

## #133 Grid logic-solvable boards: what to know

- The solver counts a board as solvable only by naked and hidden singles (plus the sign, cage and binary rules listed in
  `GridLogicSolver.kt`). The generator adds clues until that holds; the solution never changes.
- Flagged players get different boards from the others for the same seed (including a daily-style seed). A board saved in
  progress is not rebuilt when the flag changes between sessions: not checked against the restore path.
- Binary Grid Hard gets about 15 more given cells on average (38 to 53 of 100); a product decision, not a bug.

## Merging

The shared files (`GameFixFlags.kt`, `GameFixFlagsStore.kt`, `GameFixRemote.kt`, the two `GameFixRemote*Test.kt` files and this
document) are byte-identical in all four branches, so they merge in any order (an identical add/add). The same holds for the
five lines at the top of `app-flags.json` and the one line in `Supporter.kt`.
