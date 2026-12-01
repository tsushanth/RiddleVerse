// No-repeat puzzle selection for the Anagram game. Pure apart from the storage object it is given.
//
//  - Within a page session a word is never shown twice until every word of the level has been shown (a shuffle bag).
//  - Across sessions the last N words shown for the level (N = half the pool, at most 120) are left out of the bag; the
//    history is a short list of words in localStorage under HISTORY_KEY. Without usable storage it still works, it just
//    cannot remember across page loads.
//  - Today's daily word is fixed by the date (same for everyone, same on every device) and is served first, once per
//    day and level. It is never also drawn at random.
//
// `bank` is { easy: [[word, clue], ...], medium: [...], hard: [...] } (see anagramBank.json).

import { createRng, hashSeed } from '../word/lib/prng.js'
import { scrambleWord } from './anagramLogic.js'

export const HISTORY_KEY = 'rv_anagram_seen_v1'
export const LEVELS = ['easy', 'medium', 'hard']
const MAX_WINDOW = 120
const WORD_RE = /^[a-z]{3,12}$/

export const recentWindow = (poolSize) => Math.min(MAX_WINDOW, Math.floor(poolSize / 2))

export function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10)
}

/** { recent: {level: string[]}, daily: {level: 'YYYY-MM-DD'} } from storage; any missing or corrupt part is empty. */
export function readHistory(storage) {
  const out = { recent: {}, daily: {} }
  for (const l of LEVELS) out.recent[l] = []
  try {
    const raw = storage && storage.getItem(HISTORY_KEY)
    if (!raw) return out
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return out
    for (const l of LEVELS) {
      const list = data.recent && data.recent[l]
      if (Array.isArray(list)) out.recent[l] = list.filter((w) => typeof w === 'string' && WORD_RE.test(w)).slice(-400)
      const d = data.daily && data.daily[l]
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) out.daily[l] = d
    }
  } catch {
    /* unreadable storage or JSON: start empty */
  }
  return out
}

export function writeHistory(storage, history) {
  try {
    if (storage) storage.setItem(HISTORY_KEY, JSON.stringify({ v: 1, recent: history.recent, daily: history.daily }))
  } catch {
    /* quota, private mode: the in-memory copy still holds for this page load */
  }
}

function shuffle(list, rng) {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function createAnagramSelector({ bank, storage = null, rng = Math.random, now = () => new Date() }) {
  const history = readHistory(storage)
  const bags = {}
  const session = {}
  let counter = 0
  for (const l of LEVELS) { bags[l] = []; session[l] = new Set() }

  const pool = (level) => (bank[level] || []).map(([w, c]) => ({ w, c }))

  /** The word fixed for this UTC date and level. */
  function dailyWord(level, day = utcDay(now())) {
    const list = pool(level)
    if (list.length === 0) return null
    return list[hashSeed(`${day}|${level}`) % list.length]
  }

  function refill(level) {
    const all = pool(level)
    const daily = dailyWord(level)
    const dw = daily ? daily.w : null
    const recent = history.recent[level].slice(-recentWindow(all.length))
    const recentSet = new Set(recent)
    const unseen = all.filter((e) => !session[level].has(e.w) && e.w !== dw)
    let eligible = unseen.filter((e) => !recentSet.has(e.w))
    if (eligible.length === 0 && unseen.length > 0) {
      // Everything left was seen in a recent session: take the longest-ago ones first (the bag is drawn from the end).
      const age = new Map(recent.map((w, i) => [w, i]))
      bags[level] = shuffle(unseen, rng).sort((a, b) => (age.get(b.w) ?? -1) - (age.get(a.w) ?? -1))
      return
    }
    if (eligible.length === 0) {
      // The whole level has been shown this session: start a new round, still avoiding the recent window.
      session[level].clear()
      const again = all.filter((e) => e.w !== dw)
      const fresh = again.filter((e) => !recentSet.has(e.w))
      eligible = fresh.length ? fresh : again
    }
    bags[level] = shuffle(eligible, rng)
  }

  function record(level, word) {
    const list = history.recent[level].filter((w) => w !== word)
    list.push(word)
    history.recent[level] = list.slice(-Math.max(MAX_WINDOW, 1))
    session[level].add(word)
    writeHistory(storage, history)
  }

  function toPuzzle(entry, level, isDaily) {
    counter += 1
    return {
      puzzleId: `anagram-${level}-${entry.w}-${counter}`,
      puzzleType: 'anagram',
      question: scrambleWord(entry.w, rng),
      answer: entry.w.toUpperCase(),
      hint: entry.c,
      difficulty: level,
      options: [],
      daily: isDaily,
    }
  }

  /** The next puzzle for a level ('easy' | 'medium' | 'hard'), or null when the level has no words. */
  function next(level) {
    if (!LEVELS.includes(level)) level = 'medium'
    const all = pool(level)
    if (all.length === 0) return null
    const today = utcDay(now())
    if (history.daily[level] !== today) {
      history.daily[level] = today
      const daily = dailyWord(level)
      const window = history.recent[level].slice(-recentWindow(all.length))
      if (daily && !window.includes(daily.w) && !session[level].has(daily.w)) {
        record(level, daily.w)
        return toPuzzle(daily, level, true)
      }
      writeHistory(storage, history)
    }
    if (bags[level].length === 0) refill(level)
    const entry = bags[level].pop()
    record(level, entry.w)
    return toPuzzle(entry, level, false)
  }

  return { next, dailyWord, poolSize: (level) => (bank[level] || []).length }
}
