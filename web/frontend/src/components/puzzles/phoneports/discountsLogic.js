// Discounts ("Price Ordering"), as the Android app plays it (DiscountPriceOrderingPuzzleScreen.kt + MathPuzzleGenerators.
// generateDiscounts): 3 to 5 items, each with its original price and, for most, a discount badge. Tap them in order from the
// least to the most expensive final price. A wrong order costs a heart and the same items come back; 3 hearts.
import { levelOf, pick, randInt, round2 } from './levels.js'

const ITEMS = [
  ['Laptop', '💻'], ['Phone', '📱'], ['Tablet', '📊'], ['Watch', '⌚'], ['Headphones', '🎧'],
  ['Camera', '📷'], ['Speaker', '🔊'], ['Monitor', '🖥️'], ['Keyboard', '⌨️'], ['Mouse', '🖱️'],
  ['Jacket', '🧥'], ['Shoes', '👟'], ['Backpack', '🎒'], ['Sunglasses', '🕶️'], ['Book', '📚'],
]

// Android generateDiscounts per difficulty: price range, how often an item is discounted, the discounts used.
// The phone's four names map onto the site's five levels; Master plays Expert's items with a shorter clock.
const TABLE = {
  easy: { range: [20, 200], chance: 0.7, discounts: [10, 15, 20, 25] },
  medium: { range: [100, 500], chance: 0.8, discounts: [15, 20, 25, 30, 35] },
  hard: { range: [300, 1000], chance: 0.9, discounts: [20, 25, 30, 35, 40, 45] },
  expert: { range: [500, 2000], chance: 1, discounts: [25, 30, 35, 40, 45, 50] },
}
const PHONE_NAME = { 1: 'easy', 2: 'medium', 3: 'hard', 4: 'expert', 5: 'expert' }
// DiscountPriceScreenWrapper timers (easy 2:30, medium 2:00, hard 1:45, expert 1:30); Master 1:15.
const TIMER = { 1: '2:30', 2: '2:00', 3: '1:45', 4: '1:30', 5: '1:15' }
const BASE = { easy: 50, medium: 75, hard: 100, expert: 125 }
export const DISCOUNT_HEARTS = 3

export const discountTimer = (level) => TIMER[levelOf(level)]

/** { items: [{ id, name, icon, originalPrice, discountPercentage|null, finalPrice }], correctOrder: [ids cheapest first] }. */
export function generateDiscounts(level, rng = Math.random, used = new Set()) {
  const name = PHONE_NAME[levelOf(level)]
  const { range: [lo, hi], chance, discounts } = TABLE[name]
  for (let attempt = 0; attempt < 50; attempt++) {
    const count = randInt(rng, 3, 5)
    const pool = [...ITEMS]
    const items = []
    for (let i = 0; i < count; i++) {
      const [itemName, icon] = pool.splice(Math.floor(rng() * pool.length), 1)[0]
      const originalPrice = round2(lo + rng() * (hi - lo))
      const discountPercentage = rng() < chance ? pick(rng, discounts) : null
      const finalPrice = discountPercentage == null ? originalPrice : round2(originalPrice * (1 - discountPercentage / 100))
      items.push({ id: i + 1, name: itemName, icon, originalPrice, discountPercentage, finalPrice })
    }
    // Two equal final prices would make two orders right; the phone does not check, we draw again.
    if (new Set(items.map((it) => it.finalPrice)).size !== items.length) continue
    const key = items.map((it) => `${it.originalPrice}_${it.discountPercentage ?? 0}`).sort().join('|')
    if (used.has(key)) continue
    used.add(key)
    const correctOrder = [...items].sort((a, b) => a.finalPrice - b.finalPrice).map((it) => it.id)
    return { items, correctOrder }
  }
  return null
}

/** Tapping an item: select it next, or (already selected) deselect it and every item picked after it (as on the phone). */
export function toggleSelection(order, id) {
  const at = order.indexOf(id)
  return at === -1 ? [...order, id] : order.slice(0, at)
}

/** Android calculateScore for a correct order: base + time bonus + 20% perfect bonus - attempt penalty, at least 10. */
export function discountScore({ level, timeSpentSec, totalSec, attempt }) {
  const base = BASE[PHONE_NAME[levelOf(level)]]
  const timeBonus = Math.trunc(timeSpentSec <= totalSec * 0.5 ? base * 0.5 : timeSpentSec <= totalSec * 0.7 ? base * 0.3 : timeSpentSec <= totalSec * 0.9 ? base * 0.1 : 0)
  const penalty = Math.trunc(attempt === 1 ? 0 : attempt === 2 ? base * 0.2 : attempt === 3 ? base * 0.4 : base * 0.6)
  return Math.max(base + timeBonus + Math.trunc(base * 0.2) - penalty, 10)
}
