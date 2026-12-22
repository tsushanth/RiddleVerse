// Tip Calculation, as the Android app plays it (TipBubbleScreen.kt: AdaptiveTipCalculationGenerator +
// generateIncorrectTipAmountForDifficulty): a bill and a tip percentage, four bubbles float up the screen, one holds the right
// tip. A wrong tap costs a heart and new bubbles come up for the same bill; the right tap ends the game.
import { levelName, phoneLevel, pick, round2, shuffled } from './levels.js'

// Android generateForLevel: bill range and tip percentages per level name.
export const TIP_TABLE = {
  easy: { range: [20, 60], tips: [10, 15, 20, 25] },
  medium: { range: [40, 150], tips: [15, 18, 20, 22, 25] },
  hard: { range: [100, 300], tips: [17, 19, 21, 23] },
  expert: { range: [250, 600], tips: [16.5, 18.5, 20.5, 22.5, 24.5] },
  master: { range: [400, 1000], tips: [17.75, 19.75, 21.75, 23.75] },
}

/** { billAmount, tipPercentage, correctTip }. The bill is in cents so the shown bill and the shown tip agree. */
export function generateTip(level, rng = Math.random) {
  const { range: [lo, hi], tips } = TIP_TABLE[levelName(level)]
  const billAmount = round2(lo + rng() * (hi - lo))
  const tipPercentage = pick(rng, tips)
  return { billAmount, tipPercentage, correctTip: round2((billAmount * tipPercentage) / 100) }
}

// The wrong amounts: Easy is off by a quarter or a few dollars, every harder level by 10-15% or $1.50 (Android lists).
function variations(correct, level) {
  if (levelName(level) === 'easy') return [correct * 0.75, correct * 1.25, correct + 3, correct - 2]
  return [correct * 0.9, correct * 1.1, correct + 1.5, correct - 1.5, correct * 0.85, correct * 1.15]
}

/**
 * The four bubble amounts, shuffled: the right tip and three different wrong ones. The phone draws each wrong amount
 * independently, so two bubbles could show the same number (or the right one); here every bubble is different.
 */
export function tipBubbles(correctTip, level, rng = Math.random) {
  const shown = (n) => money2(n)
  const seen = new Set([shown(correctTip)])
  const wrong = []
  for (const v of shuffled(rng, variations(correctTip, level))) {
    const amount = round2(Math.max(0.01, v))
    if (wrong.length < 3 && !seen.has(shown(amount))) { seen.add(shown(amount)); wrong.push(amount) }
  }
  for (let k = 1; wrong.length < 3; k++) {
    const amount = round2(correctTip + k * 0.5)
    if (!seen.has(shown(amount))) { seen.add(shown(amount)); wrong.push(amount) }
  }
  return shuffled(rng, [{ amount: correctTip, correct: true }, ...wrong.map((amount) => ({ amount, correct: false }))])
}

const money2 = (n) => n.toFixed(2)

/** Android calculateAdaptiveTipScore for a right tap. */
export function tipScore({ level, reactionSec, attempt, billAmount, tipPercentage, hearts }) {
  const { basePoints } = phoneLevel(level)
  const complexity = billAmount >= 100 ? 1.8 : billAmount >= 50 ? 1.5 : billAmount >= 25 ? 1.2 : 1.0
  const tipBonus = tipPercentage % 5 !== 0 ? Math.trunc(basePoints * 0.4) : tipPercentage >= 25 ? Math.trunc(basePoints * 0.2) : tipPercentage <= 10 ? Math.trunc(basePoints * 0.1) : 0
  const streakMultiplier = 1 + 1 * 0.12
  const speedBonus = reactionSec <= 2 ? Math.trunc(basePoints * 0.5) : reactionSec <= 4 ? Math.trunc(basePoints * 0.3) : reactionSec <= 6 ? Math.trunc(basePoints * 0.15) : 0
  const attemptBonus = attempt === 1 ? Math.trunc(basePoints * 0.3) : Math.max(0, Math.trunc(basePoints * 0.3 * (1 - (attempt - 1) * 0.2)))
  const heartsBonus = hearts * Math.trunc(basePoints / 6)
  const mental = Math.trunc(basePoints * 0.2)
  const score = Math.trunc(basePoints * complexity * streakMultiplier) + tipBonus + speedBonus + attemptBonus + heartsBonus + mental
  return Math.max(score, Math.trunc(basePoints / 4))
}

/** The tip label. The phone rounds it ("Tip: 18%" for 17.75%) while computing with 17.75; here it shows the real rate. */
export const tipLabel = (p) => `${p}%`
