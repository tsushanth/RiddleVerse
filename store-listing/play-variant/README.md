# Play listing: one proposed English variant, plus a guarded apply script

Status: proposal only. Nothing in this directory has been applied to Play, and the script cannot
apply anything on its own.

- `copy/en-US.json`: proposed title, short description, full description and screenshot captions
  (`status: proposed`).
- `copy/fr-FR.json`, `es-419.json`, `ar.json`, `fa.json`: machine drafts (`status: machine_draft`) that
  need a native read before use. The script refuses to apply any locale that is not `approved`.
- `apply_listing.py`: dry run by default (offline, prints the text and a SHA-256 fingerprint of it).
  `--apply` additionally needs `--approved-fingerprint` matching the exact text, locale files marked
  `approved`, a credentials file kept outside the repository, and a backup path for the current live text.
  It only patches the listing text inside one edit; it never touches tracks, releases or images.
- `test_apply_listing.py`: `python3 -m unittest discover -s store-listing/play-variant`

## Screenshot plan (phone, English UI, no device frame, no store badges)

| # | Caption | Screen |
|---|---|---|
| 1 | 300 riddles, easy to hard | Riddle with the hint, skip and reveal buttons |
| 2 | Unscramble the word | Anagram, easy, mid-puzzle |
| 3 | Quick math puzzles | Math, easy, mid-puzzle |
| 4 | Climb the Word Ladder | Word Ladder, easy, mid-puzzle |
| 5 | Train your memory | Memory Squares |
| 6 | A new daily puzzle, same for everyone | For You home with the Today's puzzle card |
| 7 | Stuck? A hint costs a star | Riddle with one hint shown |
| 8 | Describe a game, AI builds it | Create a Game screen |

Capture screen 6 on a day when the daily puzzle is a game that is easy to finish.
