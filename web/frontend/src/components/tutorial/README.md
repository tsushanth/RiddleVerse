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

## The rule for every tutorial: exactly one lit control, and the text only explains

At every moment of every tutorial exactly one control is lit (ring, pulse and a pointer label such as "Press Next" or "Tap the RED tile"); everything else
is dimmed or does nothing. The description explains what the thing is and why; it never has to carry the instruction alone. The board in the dialog is an
example (it says so) and cannot be pressed except for the lit control. Back, Show me and Close are quiet secondary buttons. Never describe a thing by colour
alone: pair a colour with its mark, shape, name or position. A test (`test/play/tutorialRule.test.mjs`) walks every tutorial and fails on a step with no
resolvable lit control, an empty description, a pulsing cell that is not the target, or a colour-only sentence.

Classic tutorials (`TutorialPlayer.jsx`, the default) follow it without any extra data:

- a step with `tap` / `taps`: the next cell to tap is lit with a pointer label, other cells are dimmed, Next is off until the taps are done (Show me completes them).
  The label is `tap.pointer`, else the step's `pointer` (one string for every tap, or an array with one string per tap), else made from the board
  (`defaultPointer`: "Tap RED", "Press Submit", "Tap row 2, column 3", "Tap the answer box"). Give a `pointer` where that default would not name the
  control the text names (a tube, a peg, "Tap again for a crown"). Pointers live in the `POINTERS` map at the end of `tutorialData.js`.
- any other step (and a tap step once its taps are done): Next is lit ("Press Next", "Press Play now" on the last step).
- `focus` on a step that asks for nothing is a look-here region: those cells stay bright, the rest of the board is dimmed, nothing pulses.
- `explain: true` declares a step explanation-only (the validator rejects it on a step with taps). `marks: true` on a board shows a tick, tilde or cross on
  feedback tiles, like the real Word Guess, so colour is never the only cue.
- the dimming and the lit-cell mark are applied from outside the board components (`data-lit`, `data-bright` and wrapper classes), so a board component
  never needs to know about the rule.

## Guided tutorials (practice board, one highlighted control at a time)

Set `guided: true` on a tutorial (Code Cracker and Linkup so far) and `TutorialPlayer` hands it to `GuidedPlayer.jsx`. The tutorial is a
`stage` (a practice board component registered in `GuidedPlayer.jsx` (`STAGES`), drawn with the game's own parts: Code Cracker uses `Peg` and `Feedback`, Linkup uses `Tile`, `Banner` and `ActionButton`), a `model` (`init`, `reduce`: pure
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
