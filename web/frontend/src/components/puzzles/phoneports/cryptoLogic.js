// Word Crypto, as the Android app plays it (CryptoPuzzlePreprocessor.kt + AdaptiveCryptoPuzzleScreen.kt). The quote comes
// from the server (type 'crypto': question = quote, answer = author, hint = 'Quote by ...'), the same rows the phone loads.
//
// Only the most frequent letters are hidden behind numbers; every other letter is shown. A few hidden letters start
// revealed. Tap a number, then a letter: a right letter fills every cell with that number, a wrong one costs a heart (3).
// Some cells start locked and open once the cells next to them are decoded. Solved when every number is decoded.
import { levelOf, shuffled } from './levels.js'

const GUARANTEED = ['E', 'T', 'A', 'O', 'I', 'N', 'S', 'H', 'R']
// Android preprocessQuote: share of the distinct letters to hide, and share of the hidden ones given as hints.
const REMOVAL = { easy: 0.5, medium: 0.6, hard: 0.7, expert: 0.8 }
const REVEAL = { easy: 0.4, medium: 0.25, hard: 0.15, expert: 0.1 }
const PHONE_NAME = { 1: 'easy', 2: 'medium', 3: 'hard', 4: 'expert', 5: 'expert' }

// Android generateAdaptiveCryptoConfig: locked cells and how many neighbours open them. The phone always plays index 1
// (its fallback level is Easy); here Easy keeps index 1 and each harder site level takes the next one.
const LOCKS = {
  1: { lockedRatio: 0.1, chain: 1, autoReveal: true },
  2: { lockedRatio: 0.15, chain: 2, autoReveal: false },
  3: { lockedRatio: 0.25, chain: 3, autoReveal: false },
  4: { lockedRatio: 0.35, chain: 4, autoReveal: false },
  5: { lockedRatio: 0.35, chain: 4, autoReveal: false },
}
export const CRYPTO_HEARTS = 3

const isAZ = (c) => c >= 'A' && c <= 'Z'

/** Upper case, letters and single spaces only (the phone drops punctuation and digits too). */
export const cleanQuote = (text) => String(text || '').toUpperCase().replace(/[^\p{L}\s]/gu, '').replace(/\s+/g, ' ').trim()

/**
 * Build a puzzle from a quote. Returns null when there is nothing to decode.
 * { text, words: [[{ ch, pos }]], numberOf: { letter: n }, revealed: [letters], locked: Set(pos), deps: { pos: [pos] } }
 * pos counts letters and the single spaces between words, as on the phone.
 */
export function buildCrypto(quote, siteLevel, rng = Math.random) {
  const level = levelOf(siteLevel)
  const text = cleanQuote(quote)
  const letters = [...text].filter(isAZ)
  if (letters.length < 3) return null
  const freq = new Map()
  for (const c of letters) freq.set(c, (freq.get(c) || 0) + 1)
  const byFreq = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c) // stable: ties keep first appearance
  const name = PHONE_NAME[level]

  // selectCharactersToHide
  const hidden = new Set(GUARANTEED.filter((c) => freq.has(c)))
  const target = Math.trunc(freq.size * REMOVAL[name])
  const more = Math.max(0, target - hidden.size)
  byFreq.slice(0, more + hidden.size).forEach((c) => hidden.add(c))
  const finalHidden = new Set()
  for (const c of hidden) {
    const r = rng()
    if (r < 0.7) finalHidden.add(c)
    else if (r < 0.9 && freq.get(c) > 2) finalHidden.add(c)
  }
  if (finalHidden.size < 3) byFreq.slice(0, 5).forEach((c) => finalHidden.add(c))

  // createNumberMapping: numbers 1..26 handed out in a random order
  const numbers = shuffled(rng, Array.from({ length: 26 }, (_, i) => i + 1))
  const numberOf = {}
  ;[...finalHidden].forEach((c, i) => { numberOf[c] = numbers[i] })

  // selectRevealedLetters
  const revealCount = Math.trunc(finalHidden.size * REVEAL[name])
  const revealed = revealCount > 0 ? shuffled(rng, [...finalHidden]).slice(0, revealCount) : []

  // words with positions
  const words = []
  let pos = 0
  for (const w of text.split(' ')) {
    words.push([...w].map((ch) => ({ ch, pos: pos++ })))
    pos++ // the space
  }

  // convertToAdaptivePuzzleData: lock some hidden-letter cells; each depends on up to `chain` unlocked hidden cells nearby.
  const { lockedRatio, chain, autoReveal } = LOCKS[level]
  const cryptoPositions = words.flat().filter((c) => numberOf[c.ch]).map((c) => c.pos)
  const lockCount = Math.trunc(cryptoPositions.length * lockedRatio)
  const chosen = new Set(shuffled(rng, cryptoPositions).slice(0, lockCount))
  const locked = new Set()
  const deps = {}
  for (const p of chosen) {
    const d = cryptoPositions.filter((q) => q !== p && Math.abs(q - p) <= chain && !chosen.has(q)).slice(0, chain)
    // The phone also locks cells with no neighbour to open them; those never open, and a number found only there can
    // never be picked. Such cells stay unlocked here.
    if (d.length) { locked.add(p); deps[p] = d }
  }
  return { text, words, numberOf, revealed, locked, deps, autoReveal }
}

export const letterOfNumber = (puzzle, n) => Object.keys(puzzle.numberOf).find((c) => puzzle.numberOf[c] === n)

/** The starting decoded map { number: letter } (the revealed letters). */
export function initialMapping(puzzle) {
  const m = {}
  for (const c of puzzle.revealed) m[puzzle.numberOf[c]] = c
  return m
}

/** Locked cells still closed after `mapping` changed (a cell opens when every cell it depends on is decoded). */
export function stillLocked(puzzle, locked, mapping) {
  const cellLetter = {}
  for (const cell of puzzle.words.flat()) cellLetter[cell.pos] = cell.ch
  const next = new Set()
  for (const p of locked) {
    const open = (puzzle.deps[p] || []).every((q) => mapping[puzzle.numberOf[cellLetter[q]]] !== undefined)
    if (!open) next.add(p)
  }
  return next
}

export const isSolved = (puzzle, mapping) => Object.entries(puzzle.numberOf).every(([c, n]) => mapping[n] === c)

/** Numbers the player can tap now: hidden-letter cells that are not locked. */
export function selectableNumbers(puzzle, locked) {
  const s = new Set()
  for (const cell of puzzle.words.flat()) if (puzzle.numberOf[cell.ch] && !locked.has(cell.pos)) s.add(puzzle.numberOf[cell.ch])
  return s
}

/** The author from 'Quote by "X"' / 'Quote by X', else the answer column. */
export function authorOf(hint, answer) {
  const m = /Quote by\s+"?([^"]+)"?/i.exec(String(hint || ''))
  return (m && m[1].trim()) || String(answer || '').trim() || 'Unknown'
}

