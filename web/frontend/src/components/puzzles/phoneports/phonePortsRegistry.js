// Phone-game ports: Word Crypto, Discounts, Percentage, Tip Calculation, Purchasing, Progressive Reveal, played as on Android.
// Picked up by import.meta.glob in PuzzleRenderer.jsx (only *TypeMap / *Renderers exports are merged).
//
// Each port replaced the web game that had the same slot, and keeps that game's renderer key (so the old /puzzle/<key>
// routes, the Daily rows and the tutorials keep working); the phone keys are added here as aliases of those keys.
//   crypto -> cryptoword (already in PuzzleRenderer), percentages -> percentage, discounts -> discountprice,
//   mathtipping -> tipbubble, purchasing -> subscription, progressiverevelation -> progressivereveal.
export const phonePortsTypeMap = {
  percentages: 'percentage',
  discounts: 'discountprice',
  mathtipping: 'tipbubble',
  purchasing: 'subscription',
  progressiverevelation: 'progressivereveal',
}

// The phone names, for the puzzle page heading and the browser tab, under the phone keys and the old web keys.
export const phonePortNames = {
  crypto: 'Word Crypto', cryptoword: 'Word Crypto',
  discounts: 'Discounts', discountprice: 'Discounts',
  percentages: 'Percentage', percentage: 'Percentage',
  mathtipping: 'Tip Calculation', tipbubble: 'Tip Calculation',
  purchasing: 'Purchasing', subscription: 'Purchasing',
  progressiverevelation: 'Progressive Reveal', progressivereveal: 'Progressive Reveal',
}

const PORTED = new Set(Object.keys(phonePortNames))

/**
 * What PuzzlePage plays for these types instead of asking the server: a puzzle carrying the chosen level (1..5). The math
 * games generate in the browser, as the phone does offline; Word Crypto and Progressive Reveal load their server row
 * themselves (the same rows the phone loads). Null for every other type.
 */
export function phonePortPuzzle(type, level, now = Date.now()) {
  if (!PORTED.has(type)) return null
  return { puzzleId: `local-${type}-${now}`, puzzleType: type, question: '', answer: '', hint: '', options: [], difficulty: level }
}

/** "<phone name> | RiddleVerse" for the browser tab. */
export const phonePortTitle = (type) => `${phonePortNames[type] || 'Puzzle'} | RiddleVerse`
