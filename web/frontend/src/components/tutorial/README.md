# Guided tutorials (web)

A tutorial is data in `tutorialData.js`: a small sample board and a list of steps. A step either explains, or asks the
learner to tap one highlighted cell; the tap applies the step's `set` patch so the board shows what the rule does.
`TutorialPlayer.jsx` plays any tutorial; `tutorialLogic.js` holds the pure state functions and `validateTutorial`.

To add a game: add an entry to `TUTORIALS` (board `kind` is `lights`, `cages`, `signs`, `hive`, `words` or `trail`; a new look needs a board component in
`TutorialPlayer.jsx`). A step can ask for one tap (`tap`) or several in order (`taps: { list, word? }`), then extend `test/play/tutorial.test.mjs` with a check that the scripted
finish is a real solution under the game's own rules, and add the slug to `TUTORIAL_SLUGS` in `tutorialMap.js` (a test keeps the two equal).

Where it shows: every page that plays a game renders `<TutorialHelp type surface typeMap />` (public play page, Daily, signed-in
`/puzzle/:type`; a test fails if a page that uses `PuzzleRenderer` does not). The button is always visible. `tutorialSlugFor` maps a
puzzle type (any case, any `PuzzleRenderer` alias) to its tutorial. On a first visit the play page and the signed-in page open it
once by itself; the Daily, and any slug in `TIMED_SLUGS` (countdowns, memorise-then-hide), never do: the button pulses once instead.
Never for automated browsers. One seen flag per game (`rv_tutorial_seen_<slug>`) is shared by all surfaces.

While a tutorial is open the game is paused (`utils/tutorialPause.js`): countdowns and clocks stop, key presses stay in the tutorial,
and every reported duration must be measured with `activeNow()` instead of `Date.now()` (a test scans for the old form).

## Guided tutorials (practice board, one highlighted control at a time)

Set `guided: true` on a tutorial (Code Cracker is the first) and `TutorialPlayer` hands it to `GuidedPlayer.jsx`. The tutorial is a
`stage` (a practice board component registered in `GuidedPlayer.jsx`, drawn with the game's own parts), a `model` (`init`, `reduce`: pure
state, scripted with the game's real rules) and steps. A step either explains or asks for presses:

- explaining step (`say`, optional `look: [region]` to keep parts of the board bright): the one highlighted control is Next ("Press Next").
- doing step (`do: [{ id, label }]`, `ok`): the one highlighted control is the next control in the list, with its `label` in a pointer bubble
  ("Tap this Red peg"). Everything else on the board is dimmed and does nothing, Next is off, and a moment after the last press the
  tutorial moves on by itself and shows `ok`.
- The last step must explain; its highlight is "Press Play now". Show me completes a doing step for the player. Back and Close always work.

`guidedLogic.js` holds the pure functions and `validateGuided`; `test/play/tutorial.test.mjs` replays the scripted presses against the
game's own rules. Texts name every colour together with its shape. Tutorial strings are English only (not in `shared/i18n`).

Second guided tutorial: Context Switch (`contextTutorial.js`, `contextModel.js`, `ContextStage.jsx`; signed-in `/puzzle/contextswitch` only, it is not
in the public catalog). Its practice board is the page itself (counters, Difficulty card, streak badge, round card): the round is the game's own
`ContextSwitchBoard` (exported from `ContextSwitchPuzzle.jsx`, which the real game draws too), with the game's own `PuzzleTimer` and
`DifficultySelector`; the result banner and Next Puzzle button repeat `PuzzlePage.jsx` markup and `test/play/tutorialContextSwitch.test.mjs`
fails if the two drift. A stage may read extra step fields: `look` (regions kept bright) and, here, `show` (`'result'` or `'wrong'`, which
card to draw). Parts that must not be pressed are dimmed and `inert`; the Tab loop skips `inert` content. The game is timed, so it is in
`TIMED_SLUGS` (the tutorial button pulses on a first visit instead of opening over the clock).
