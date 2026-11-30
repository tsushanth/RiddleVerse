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
