// Shared helpers for the phone-game ports (Word Crypto, Discounts, Percentage, Tip Calculation, Purchasing, Progressive
// Reveal). Pure, no React, so node:test can run them.
//
// The site has five levels (1 Easy .. 5 Master). The Android generators are keyed by level name; each port maps the site
// level onto the generator's name with levelName(). Time limit, lives and base points come from the Android
// DifficultyManager "average" config, which is the config the phone falls back to for these games (they ask for
// "percentages", "mathtipping", "subscription" and "cryptoPuzzle", none of which has its own entry): Easy 50 s / 4 lives /
// 60 points, Medium 40 / 3 / 80, Hard 35 / 2 / 100, Expert 30 / 2 / 120. The phone has no Master there; Master keeps
// Expert's clock and lives and uses the generator's "master" numbers.

export const LEVEL_NAMES = ['easy', 'medium', 'hard', 'expert', 'master']

/** The site level 1..5 from a puzzle's difficulty (the page passes the number; served rows carry 'easy' / 'medium' / ...). */
export function levelOf(difficulty) {
  const n = Number(difficulty)
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n
  const i = LEVEL_NAMES.indexOf(String(difficulty || '').toLowerCase())
  return i >= 0 ? i + 1 : 1
}

export const levelName = (level) => LEVEL_NAMES[levelOf(level) - 1]

const AVERAGE = {
  1: { name: 'Easy', timeLimit: 50, lives: 4, basePoints: 60 },
  2: { name: 'Medium', timeLimit: 40, lives: 3, basePoints: 80 },
  3: { name: 'Hard', timeLimit: 35, lives: 2, basePoints: 100 },
  4: { name: 'Expert', timeLimit: 30, lives: 2, basePoints: 120 },
  5: { name: 'Master', timeLimit: 30, lives: 2, basePoints: 120 },
}

/** { name, timeLimit (s), lives, basePoints } for a site level. */
export const phoneLevel = (level) => AVERAGE[levelOf(level)]

export const timerString = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export const round2 = (n) => Math.round(n * 100) / 100

export const money = (n) => n.toFixed(2)

/** Integer in [lo, hi] (both included). */
export const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1))

export const pick = (rng, list) => list[Math.floor(rng() * list.length)]

export function shuffled(rng, list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Small seeded generator (mulberry32) for tests and for repeatable puzzles. */
export function seededRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Android calculateUnifiedAdaptiveScore (UnifiedAdaptiveIntegration.kt), used by Purchasing and Word Crypto:
 * base x complexity x streak, plus speed, type and lives bonuses, never under a quarter of the base.
 */
export function unifiedScore({ timeSpentSec, level, complexity, streak, challengesCompleted = 1 }) {
  const { basePoints, lives, timeLimit } = phoneLevel(level)
  const complexityMultiplier = 1 + (complexity - 1) * 0.15
  const expected = timeLimit / Math.max(1, challengesCompleted)
  const speedBonus = timeSpentSec <= expected * 0.3 ? Math.trunc(basePoints * 0.4)
    : timeSpentSec <= expected * 0.5 ? Math.trunc(basePoints * 0.3)
    : timeSpentSec <= expected * 0.7 ? Math.trunc(basePoints * 0.2)
    : timeSpentSec <= expected ? Math.trunc(basePoints * 0.1) : 0
  const streakMultiplier = 1 + streak * 0.1
  const typeBonus = Math.trunc(basePoints * 0.15)
  const per = { 5: 8, 4: 6, 3: 5, 2: 4, 1: 3 }[lives]
  const livesBonus = per ? lives * Math.trunc(basePoints / per) : 0
  const score = Math.trunc(basePoints * complexityMultiplier * streakMultiplier) + speedBonus + typeBonus + livesBonus
  return Math.max(score, Math.trunc(basePoints / 4))
}

/** "2:30" -> 150. */
export function parseTimerSec(t) {
  const [m, s] = String(t).split(':').map(Number)
  return (m || 0) * 60 + (s || 0)
}
