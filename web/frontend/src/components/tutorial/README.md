# Guided tutorials (web)

A tutorial is data in `tutorialData.js`: a small sample board and a list of steps. A step either explains, or asks the
learner to tap one highlighted cell; the tap applies the step's `set` patch so the board shows what the rule does.
`TutorialPlayer.jsx` plays any tutorial; `tutorialLogic.js` holds the pure state functions and `validateTutorial`.

To add a game: add an entry to `TUTORIALS` (board `kind` is `lights`, `cages`, `signs`, `hive`, `words` or `trail`; a new look needs a board component in
`TutorialPlayer.jsx`). A step can ask for one tap (`tap`) or several in order (`taps: { list, word? }`), then extend `test/play/tutorial.test.mjs` with a check that the scripted
finish is a real solution under the game's own rules. The play page shows the "Show me how to play" button and opens
the tutorial once on the first visit (never for automated browsers) for every game that has an entry.
