// The practice game inside the Context Switch tutorial: two fixed rounds, the game's own answer check, no scoring, no telemetry.
// Pure state functions (no React) so a test can replay the scripted tutorial against the real rules.
import { isCorrectOption } from '../puzzles/contextSwitchLogic.js'

// Round 1 is a round the real game can show: the word "cast", its Actors meaning, and three meanings of other words
// (crane is a Bird and a Machine, bolt is Lightning). test/play/tutorial.test.mjs checks all of it against the game's own word bank.
// Round 2 is only shown after Next Puzzle, to show that a new word loads.
export const ROUNDS = [
  { word: 'cast', sentence: 'The ___ of the play took a bow.', options: ['Bird', 'Lightning', 'Actors', 'Machine'], answer: 'Actors', timer: '0:20' },
  { word: 'bolt', sentence: 'A ___ of lightning struck the tree.', options: ['Season', 'Lightning', 'Sound', 'Medical wrap'], answer: 'Lightning', timer: '0:20' },
]
// What the page shows after one right answer: +10 points (trophy) and +10 coins (PuzzlePage handleCorrect), streak 1.
export const REWARD = { score: 10, coins: 10, streak: 1 }

export const init = () => ({ round: 0, picked: null })

/**
 * Actions: 'pick:<n>' taps answer n once (the letter A-D is n + 1); 'nextpuzzle' is the Next Puzzle button after an answer.
 * Anything else, or a press that cannot happen now, changes nothing.
 */
export function reduce(state, id) {
  if (id.startsWith('pick:')) {
    const n = Number(id.slice(5))
    if (state.picked !== null || !(n >= 0 && n < ROUNDS[state.round].options.length)) return state
    return { ...state, picked: n }
  }
  if (id === 'nextpuzzle') {
    if (state.picked === null || state.round >= ROUNDS.length - 1) return state
    return { round: state.round + 1, picked: null }
  }
  return state
}

export const roundOf = (state) => ROUNDS[state.round]
export const isRight = (state) => state.picked !== null && isCorrectOption(roundOf(state).options[state.picked], roundOf(state).answer)
