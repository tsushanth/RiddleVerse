// Word Connotations (phone: SwipeWordScreen). The server sends a topic with positive and negative words; each word is
// shown once and the player sorts it left (negative) or right (positive) before the countdown ends.
import { shuffled, tierOf } from './rng.js'

// Phone: 60 seconds for every puzzle. The web's five levels change the countdown around that (Medium = the phone).
export const SECONDS = [75, 60, 50, 40, 30]
// The phone counts any finished round as a win; the web asks for three quarters of the words right.
export const PASS_SHARE = 0.75

const words = (v) => (Array.isArray(v) ? v.map((w) => String(w ?? '').trim()).filter(Boolean) : [])

/** Reads the stored puzzle (question is a JSON string or object). Returns null when there are no words to sort. */
export function parseConnotation(puzzle) {
  let q = puzzle?.question
  if (typeof q === 'string') {
    try { q = JSON.parse(q) } catch { return null }
  }
  if (!q || typeof q !== 'object') return null
  const positive = words(q.positiveWords)
  const negative = words(q.negativeWords)
  if (positive.length + negative.length === 0) return null
  return {
    topic: String(q.topic || '').trim() || 'Word Connotations',
    hint: String(q.hint || puzzle?.hint || '').trim(),
    positive,
    negative,
  }
}

/** The words in play order: [{ word, positive }]. */
export function deckOf(data, rng = Math.random) {
  return shuffled(rng, [...data.positive.map((word) => ({ word, positive: true })), ...data.negative.map((word) => ({ word, positive: false }))])
}

export const secondsFor = (difficulty) => SECONDS[tierOf(difficulty)]

/** Whether `correct` right answers out of `total` words passes the round. */
export const passes = (correct, total) => total > 0 && correct >= Math.ceil(total * PASS_SHARE)
