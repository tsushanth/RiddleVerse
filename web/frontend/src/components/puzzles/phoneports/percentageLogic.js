// Percentage, as the Android app plays it (PercentagePuzzleScreen.kt + AdaptiveMathPuzzleGenerators.generatePercentageForLevel):
// one "P% OF N = ?" question, the answer is always a whole number, typed on a number pad, one answer per game.
import { levelName, phoneLevel, pick, randInt } from './levels.js'

// Android generatePercentageForLevel: base number range and the percentages used, per level name.
export const PERCENTAGE_TABLE = {
  easy: { range: [20, 100], percentages: [10, 20, 25, 50] },
  medium: { range: [100, 500], percentages: [10, 15, 20, 25, 30] },
  hard: { range: [200, 1000], percentages: [15, 18, 22, 25, 35] },
  expert: { range: [500, 2000], percentages: [12, 18, 22, 28, 35, 45] },
  master: { range: [800, 3000], percentages: [16, 24, 32, 36, 44, 52] },
}

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b))

function hintFor(percentage) {
  if (percentage === 10) return '10% is the same as dividing by 10'
  if (percentage === 20) return '20% is the same as dividing by 5'
  if (percentage === 25) return '25% is the same as dividing by 4'
  if (percentage === 50) return '50% is the same as dividing by 2'
  return `Multiply by ${percentage}, then divide by 100`
}

/** { total, percentage, answer, hint }. The base is a multiple of 100/gcd(p,100), so the answer is whole. `used` avoids repeats. */
export function generatePercentage(level, rng = Math.random, used = new Set()) {
  const name = levelName(level)
  const { range: [lo, hi], percentages } = PERCENTAGE_TABLE[name]
  for (let attempt = 0; attempt < 50; attempt++) {
    const percentage = pick(rng, percentages)
    const step = 100 / gcd(percentage, 100)
    const minMult = Math.ceil(lo / step)
    const maxMult = Math.floor(hi / step)
    if (minMult > maxMult) continue
    const total = randInt(rng, minMult, maxMult) * step
    const answer = (total * percentage) / 100
    if (!Number.isInteger(answer) || total < lo || total > hi) continue
    const key = `${name}_${total}_${percentage}`
    if (used.has(key)) continue
    used.add(key)
    return { total, percentage, answer, hint: hintFor(percentage) }
  }
  return { total: 100, percentage: 20, answer: 20, hint: 'Multiply by 20 and divide by 100' }
}

/** Android calculateAdaptivePercentageScore for a first-try answer (attempt 1, streak 1, no hearts lost). */
export function percentageScore({ correct, answer, guess, percentage, timeSpentSec, level }) {
  if (!correct) return 0
  const { basePoints, timeLimit, lives } = phoneLevel(level)
  const complexity = percentage % 10 !== 0 ? 1.8 : percentage % 5 !== 0 ? 1.5 : percentage >= 50 ? 1.3 : percentage <= 10 ? 1.2 : 1.0
  const mental = { 10: 0.1, 20: 0.15, 25: 0.2, 50: 0.1 }[percentage] ?? 0.3
  const accuracy = answer !== 0 ? 1 - Math.abs(guess - answer) / answer : guess === 0 ? 1 : 0
  const accuracyBonus = accuracy >= 0.99 ? Math.trunc(basePoints * 0.4) : accuracy >= 0.95 ? Math.trunc(basePoints * 0.2) : 0
  const speedBonus = timeSpentSec <= timeLimit * 0.3 ? Math.trunc(basePoints * 0.5)
    : timeSpentSec <= timeLimit * 0.5 ? Math.trunc(basePoints * 0.3)
    : timeSpentSec <= timeLimit * 0.7 ? Math.trunc(basePoints * 0.1) : 0
  const livesBonus = lives * Math.trunc(basePoints / 6)
  const score = Math.trunc(basePoints * complexity * 1.1) + Math.trunc(basePoints * mental) + accuracyBonus + speedBonus + livesBonus
  return Math.max(score, Math.trunc(basePoints / 4))
}
