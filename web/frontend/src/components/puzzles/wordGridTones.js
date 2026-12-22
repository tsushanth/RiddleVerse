// Cell colours shared by Word Snake and Word Search, so both games mark letters the same way.
//
// The page background is a purple gradient. Translucent purple or green fills on it all came out as mid-tone purples that
// could not be told apart (owner report 2026-12-21: "purple on purple"). So:
//   - a plain letter sits on a darkened tile (black/20), white text at least 5:1 anywhere on the gradient;
//   - every marked letter gets a solid light fill with dark text: at least 3:1 against the plain tiles around it and
//     well over 4.5:1 for the letter itself, wherever it sits on the gradient;
//   - the three marks use three hues (selected: sky blue, found: green, the hues of the Android screen made lighter so
//     they read on purple; hint: yellow) and each also carries a non-colour cue (selection order number, found word
//     number, the hint arrow).
// test/word/wordsearch.logic.test.mjs checks these ratios.

export const CELL_TONE = {
  idle: 'bg-black/20 text-white border-white/15',
  candidate: 'bg-black/20 text-white border-dashed border-white/80', // a plain letter that could come next
  selected: 'bg-sky-300 text-sky-950 border-white ring-2 ring-white',
  found: 'bg-green-300 text-green-950 border-green-700',
  hint: 'bg-yellow-300 text-yellow-950 border-yellow-700 ring-2 ring-yellow-100',
}

// Small corner marks (order number, word number, hint arrow) in the same dark ink as the letter on that fill.
export const BADGE_TONE = {
  idle: 'text-white',
  selected: 'text-sky-950',
  found: 'text-green-950',
  hint: 'text-yellow-950',
}

/** Which mark a cell shows. Selection wins over a hint, a hint over a found word. */
export function cellState({ selected, found, hint }) {
  if (selected) return 'selected'
  if (hint) return 'hint'
  if (found) return 'found'
  return 'idle'
}

/** Full class list for a cell's colours. */
export function cellTone(state, isCandidate) {
  return state === 'idle' && isCandidate ? CELL_TONE.candidate : CELL_TONE[state]
}
