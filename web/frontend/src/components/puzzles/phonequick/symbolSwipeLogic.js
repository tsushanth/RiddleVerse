// Symbol Swipe (type key `symbolswipe`), ported from android/.../AdaptiveSymbolSwipePuzzleScreen.kt.
// Rules: two symbols are picked for the game, one for LEFT and one for RIGHT. Symbols come one at a time: swipe each toward
// its side. A wrong swipe costs a life; out of lives or out of time loses; every symbol swiped wins. Correct swipes in a row
// raise a multiplier (x2 from 3, x3 from 5, x4 from 10, x5 from 15).
import { PHONE_LEVELS, levelOf, unifiedScore } from './phoneLevels.js'

/** The phone's eight symbols and colours (SymbolSwipePuzzleScreen.kt GameSymbol). */
export const SYMBOLS = [
  { id: 'star', name: 'Star', color: '#2DC98E' },
  { id: 'circle', name: 'Circle', color: '#3AA0FF' },
  { id: 'triangle', name: 'Triangle', color: '#FFB020' },
  { id: 'diamond', name: 'Diamond', color: '#E91E63' },
  { id: 'square', name: 'Square', color: '#9B5DE5' },
  { id: 'heart', name: 'Heart', color: '#FF8C00' },
  { id: 'hexagon', name: 'Hexagon', color: '#3AA0FF' },
  { id: 'cross', name: 'Cross', color: '#795548' },
]

/** generateAdaptiveSymbolSwipeConfig, Beginner..Expert as Easy..Master. Lives come from the shared phone table. */
export const SWIPE_LEVELS = {
  1: { symbolCount: 10, timePerSymbol: 4.0, totalTime: 40 },
  2: { symbolCount: 15, timePerSymbol: 3.0, totalTime: 45 },
  3: { symbolCount: 20, timePerSymbol: 2.5, totalTime: 50 },
  4: { symbolCount: 25, timePerSymbol: 2.0, totalTime: 50 },
  5: { symbolCount: 30, timePerSymbol: 1.5, totalTime: 45 },
}

export const swipeConfig = (level) => ({ ...SWIPE_LEVELS[levelOf(level)], lives: PHONE_LEVELS[levelOf(level)].lives })

export function newSwipeGame(level, rng = Math.random) {
  const cfg = swipeConfig(level)
  const pool = [...SYMBOLS]
  const left = pool.splice(Math.floor(rng() * pool.length), 1)[0]
  const right = pool.splice(Math.floor(rng() * pool.length), 1)[0]
  const sequence = Array.from({ length: cfg.symbolCount }, () => (rng() < 0.5 ? left.id : right.id))
  return { level: levelOf(level), left, right, sequence, index: 0, lives: cfg.lives, streak: 0, multiplier: 1, score: 0, correct: 0, answers: 0, over: null }
}

export const multiplierFor = (streak) => (streak >= 15 ? 5 : streak >= 10 ? 4 : streak >= 5 ? 3 : streak >= 3 ? 2 : 1)

/** One swipe ('left' | 'right'). Returns the next state plus { ok, points } for the feedback line. */
export function swipe(state, direction) {
  if (state.over || state.index >= state.sequence.length) return { state, ok: null, points: 0 }
  const cfg = swipeConfig(state.level)
  const need = state.sequence[state.index] === state.left.id ? 'left' : 'right'
  const ok = direction === need
  const s = { ...state, answers: state.answers + 1 }
  let points = 0
  if (ok) {
    s.correct += 1
    s.streak += 1
    s.multiplier = multiplierFor(s.streak)
    // phone: the score uses the symbol's time allowance and the streak before this swipe counted (consecutiveCorrect is
    // already incremented when calculateScore runs, so the new streak is used)
    points = unifiedScore({ correct: true, timeSpentMs: cfg.timePerSymbol * 1000, level: s.level, challengeComplexity: Math.floor(cfg.symbolCount / 10), streak: s.streak, challengesCompleted: s.answers, puzzleType: 'symbolSwipe' }) * s.multiplier
    s.score += points
  } else {
    s.streak = 0
    s.multiplier = 1
    s.lives = Math.max(0, s.lives - 1)
    if (s.lives === 0) { s.over = 'lost'; return { state: s, ok, points } }
  }
  s.index += 1
  if (s.index >= s.sequence.length) s.over = 'won'
  return { state: s, ok, points }
}
