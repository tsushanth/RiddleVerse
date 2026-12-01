// The practice game inside the Code Cracker tutorial: a fixed secret, the game's own feedback rule, no scoring, no telemetry.
// Pure state functions (no React) so a test can replay the scripted tutorial against the real rules.
import { feedback } from '../puzzles/word/lib/codeCrackerLogic.js'

// Secret: Blue, Red, Yellow, Purple (colour numbers 1, 0, 3, 4). Six colours, four pegs, ten tries (the Medium level).
export const PRACTICE = { secret: [1, 0, 3, 4], positions: 4, colors: 6, tries: 10 }

export const init = () => ({ guesses: [], current: Array(PRACTICE.positions).fill(-1) })

/** Actions: 'pick:<colour>' fills the next empty slot, 'check' scores a full row (an incomplete row changes nothing). */
export function reduce(state, id) {
  if (id.startsWith('pick:')) {
    const colour = Number(id.slice(5))
    const slot = state.current.indexOf(-1)
    if (slot < 0 || !(colour >= 0 && colour < PRACTICE.colors)) return state
    const current = state.current.slice()
    current[slot] = colour
    return { ...state, current }
  }
  if (id === 'check') {
    if (state.current.includes(-1)) return state
    return { guesses: [...state.guesses, { pegs: state.current, fb: feedback(PRACTICE.secret, state.current) }], current: Array(PRACTICE.positions).fill(-1) }
  }
  return state
}

export const isCracked = (state) => state.guesses.length > 0 && state.guesses[state.guesses.length - 1].fb.exact === PRACTICE.positions
