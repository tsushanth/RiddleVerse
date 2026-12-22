// Purchasing ("Subscription Calculations"), as the Android app plays it (AdaptiveSubscriptionPuzzleScreen.kt:
// AdaptiveSubscriptionPuzzleGenerator): a payment and how often it is paid ("$42 WEEKLY"); pick what it costs a year from
// four amounts. One answer per game.
import { levelName, pick, randInt, shuffled, unifiedScore } from './levels.js'

export const PER_YEAR = { daily: 365, weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, 'semi-annual': 2, yearly: 1 }

// Android generateForLevel per level name: payment range, frequencies, what is being paid for.
export const PURCHASING_TABLE = {
  easy: { range: [15, 60], frequencies: ['monthly', 'weekly', 'quarterly'], purposes: ['Software license', 'Fitness app', 'News subscription', 'Cloud storage'] },
  medium: { range: [30, 150], frequencies: ['monthly', 'weekly', 'quarterly', 'biweekly', 'semi-annual'], purposes: ['Enterprise software', 'Professional training', 'Insurance premium'] },
  hard: { range: [75, 300], frequencies: ['weekly', 'biweekly', 'semi-annual', 'daily'], purposes: ['Commercial lease', 'Fleet management', 'Enterprise license'] },
  expert: { range: [200, 750], frequencies: ['biweekly', 'daily'], purposes: ['Major equipment lease', 'Large facility rental', 'Enterprise contract'] },
  master: { range: [500, 1500], frequencies: ['daily'], purposes: ['Industrial complex', 'Major infrastructure', 'Enterprise operations'] },
}

// How far the wrong amounts stray from the right one (Android generateOptions): closer on harder levels.
const SPREAD = { easy: 0.25, medium: 0.2, hard: 0.15, expert: 0.1, master: 0.1 }

/**
 * { payment, frequency, purpose, yearlyTotal, options }. The payment is whole dollars: the phone shows payment.toInt()
 * but works the yearly total out from the unrounded payment, so its right answer can differ from what the shown numbers give.
 */
export function generatePurchasing(level, rng = Math.random) {
  const name = levelName(level)
  const { range: [lo, hi], frequencies, purposes } = PURCHASING_TABLE[name]
  const payment = randInt(rng, lo, hi - 1)
  const frequency = pick(rng, frequencies)
  const purpose = pick(rng, purposes)
  const yearlyTotal = payment * PER_YEAR[frequency]
  return { payment, frequency, purpose, yearlyTotal, options: purchasingOptions(yearlyTotal, name, rng) }
}

/** The right total and three different wrong ones within +-spread of it, shuffled. */
export function purchasingOptions(correct, name, rng = Math.random) {
  const spread = SPREAD[name] ?? 0.2
  const options = new Set([correct])
  for (let tries = 0; options.size < 4 && tries < 200; tries++) {
    const option = Math.trunc(correct * (1 + (rng() * 2 - 1) * spread))
    if (option > 0 && option !== correct) options.add(option)
  }
  for (let k = 1; options.size < 4; k++) options.add(correct + k)
  return shuffled(rng, [...options])
}

export const frequencyLabel = (f) => f.charAt(0).toUpperCase() + f.slice(1)

/** Android scores a right answer with calculateUnifiedAdaptiveScore; complexity = payment / 100, between 1 and 5. */
export function purchasingScore({ level, payment, timeSpentSec }) {
  const complexity = Math.min(5, Math.max(1, Math.trunc(payment / 100)))
  return unifiedScore({ timeSpentSec, level, complexity, streak: 1 })
}
