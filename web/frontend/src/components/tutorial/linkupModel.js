// The practice game inside the Linkup tutorial: a fixed puzzle played with the game's own rules (linkupLogic.js), no scoring, no telemetry.
// Pure state functions (no React) so a test can replay the scripted tutorial against the real rules.
import * as L from '../puzzles/linkup/linkupLogic.js'

// Four groups of four. LIME is the overlap: a colour too, but the colours group is full without it.
export const PRACTICE_PUZZLE = {
  id: 'tutorial-practice',
  groups: [
    { tier: 1, title: 'Colours', words: ['RED', 'BLUE', 'GREEN', 'PINK'] },
    { tier: 2, title: 'Fruit', words: ['PEAR', 'LIME', 'PLUM', 'APPLE'] },
    { tier: 3, title: 'Pets', words: ['CAT', 'DOG', 'FISH', 'BIRD'] },
    { tier: 4, title: 'Shapes', words: ['SQUARE', 'STAR', 'CIRCLE', 'HEART'] },
  ],
  redHerrings: new Set(['LIME']),
}
export const PRACTICE_PROFILE = L.profile('medium')

export const init = () => L.newState()

/** Actions: 'tile:<WORD>' selects or deselects a tile (the game's toggle), 'submit' submits the four selected tiles. */
export function reduce(state, id) {
  if (id.startsWith('tile:')) return L.toggle(PRACTICE_PUZZLE, state, id.slice(5))
  if (id === 'submit') return L.submit(PRACTICE_PUZZLE, state).state
  return state
}

/** The tiles still in play, in the game's own order. */
export const tilesOf = (state) => L.available(PRACTICE_PUZZLE, state)
