# Content packs

Small, dated sets of puzzles shipped as data (`android/app/src/main/assets/packs`), switched on by a remote flag that is OFF by default.

## What is in the first release

| Pack | Language | Content | Unlocks |
|---|---|---|---|
| `starter10_en` | en | 6 Easy riddles + 4 Easy word ladders, each built to finish in under 90 seconds | launch |
| `riddles_fr_a`, `riddles_ar_a`, `riddles_fa_a` | fr, ar, fa | 30 riddles each (10 starter, 10 easy, 8 medium, 2 hard) | launch |
| `ladders_en_w1`, `riddles_{fr,ar,fa}_w1` | en, fr, ar, fa | 10 Easy ladders, 10 riddles per language | launch + 1 week |
| `riddles_en_w2`, `riddles_{fr,ar,fa}_w2` | en, fr, ar, fa | 10 riddles each | launch + 2 weeks |

166 riddles and 14 ladders in total. The French, Arabic and Persian files are machine drafts (see `review` in each file) and need a native read before the flag is switched on for those languages.

All content is original. Riddles were written for this repository (no third-party collection was copied or paraphrased). Ladders use only words from the game's own word list. The method of each set is in the `source` field of its file.

## How it behaves

- Flag: `content_packs` in `web/frontend/public/app-flags.json` (served from the site root). Default `false`. The app caches it for 12 hours and keeps the last value if the fetch fails.
- While OFF, `WordPuzzleRegistry.createPuzzle` does exactly what it did before.
- When ON, for a puzzle the player chose (never a seeded daily puzzle):
  - Riddles: unseen riddles of the app language's unlocked packs first (starter set in id order, then the newest pack), the original bank afterwards.
  - Word Ladder on Easy: the four starter ladders, then the newest ladder pack, the generator afterwards.
- Nothing is served twice. Any error falls back to the normal puzzle.
- Weekly unlock: `weeksAfterLaunch` in `manifest.json`. `launchDate` in the manifest is the release day (`YYYY-MM-DD`); while it is `null`, each install counts from the day it first read the packs.
- Matching: each pack file carries a `match` profile (fillers and articles of its language, apostrophe handling, the first word prefix `ال`, and the length from which one typo is tolerated: 5 letters for English and French, 6 for Arabic and Persian). The original pack keeps its old rules. Riddles whose answer has a common-word neighbour within one edit (for example bread / break) are marked `strict` and get no typo tolerance.

## Measurement

`puzzle_events.content_pack_id` is set on `start`, `complete`, `fail` and `abandon` of pack puzzles (`starter10_<lang>`, `riddles_<lang>_a|w1|w2`, `ladders_en_w1`, and `riddles_v1` for riddles served from the original bank while the flag is ON). It is a fixed id from the app assets, never a user id. Migration `20261130120000_puzzle_events_content_pack.sql` adds the column and three count-only views (`content_pack_outcomes`, `content_pack_reach_daily`, `content_pack_return_by_cohort`). The ingest route keeps working before the migration is applied.

Compare, over the same days, `content_pack_outcomes` rows for a pack against the `untagged` rows of the same `puzzle_type` and `difficulty` (for ladders: `wordladder` / `easy` untagged; for riddles: `riddles_v1`).

## Adding a pack

1. Write `scripts/content_packs/src/<pack>.txt` (format in the header of `build_packs.py`).
2. `python3 scripts/content_packs/build_packs.py` writes the JSON files and the manifest.
3. `python3 scripts/content_packs/validate_packs.py --sample 30` must print `OK`.
4. `python3 -m unittest discover -s scripts/content_packs/tests -p "test_*.py"` and the Android unit tests `ContentPack*Test` must pass.

The validator checks schema, ids, lengths, casing, hidden characters, script-specific letter forms, that the matcher accepts every answer, that no answer appears in the question or the first two hints, hint 3 against the answer, duplicate and near-duplicate riddles (inside the pack, across packs of the language and against the shipped English bank), duplicate accepted answers, typo collisions between riddles, common-word neighbours, an offensive-word list, starter rules, and for ladders: word list membership, one letter per step, no repeats, par equal to the shortest path, familiar start and target, duplicates.

## Surfacing (for the Home layer)

`ContentPacks.promo(context)` returns the pack to promote (the starter set while any of it is unseen, then the newest unlocked pack with unseen items), how many items are left, and the puzzle type and difficulty to open. It draws nothing. Suggested use: an "Easy starter" row and a "What's new" card, both hidden when it returns null; tapping opens the normal create-puzzle path, which serves the pack item.

## Notification hook

A weekly push or email can read the schedule from `manifest.json`: pack id, language, `weeksAfterLaunch`. Whatever opens a riddles or Word Ladder (Easy) puzzle through the normal create-puzzle path is served a pack item while the flag is ON. Whether the existing deep links reach that path was not checked here.
