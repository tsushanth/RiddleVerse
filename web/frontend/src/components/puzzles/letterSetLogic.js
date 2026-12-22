// Letter Set rules, kept free of React so they can be unit tested.
//
// A word counts when it (a) has at least MIN_WORD letters, (b) can be spelled with the puzzle's tiles (each
// tile once), (c) is not blocked, and (d) is either in the puzzle's own authored list or a real English word
// in the bundled dictionary. The authored list only supplies points; it no longer decides what is a word.
import { isBlockedLetterSetWord } from './letterSetBlocklist.js'

export const MIN_WORD = 3 // same as the generator, the Android game and the iOS game
export const TARGET_RATIOS = { bronze: 0.15, silver: 0.35, gold: 0.6 } // backend letterSetGenerator.js
export const TARGET_MINIMUMS = { bronze: 1, silver: 2, gold: 3 }
export const DEFAULT_TARGETS = { bronze: 2, silver: 4, gold: 7 } // used only when a puzzle ships none

/** Points for a word the puzzle did not list: the generator's formula for a common word. */
export function wordPoints(word) {
  return 10 + Math.max(0, String(word).length - 3) * 3
}

/** The generator's sanity rule: a word needs a vowel (y counts). Keeps abbreviations like PST/TSK out. */
const hasVowel = (w) => /[aeiouy]/i.test(w)

export function canForm(word, letters) {
  const left = new Map()
  for (const l of letters) {
    const k = String(l).toLowerCase()
    left.set(k, (left.get(k) || 0) + 1)
  }
  for (const c of String(word).toLowerCase()) {
    const n = left.get(c) || 0
    if (n === 0) return false
    left.set(c, n - 1)
  }
  return true
}

/** Authored entries may be strings or { word, points }. Returns a Map of UPPERCASE word -> points. */
export function authoredMap(list) {
  const map = new Map()
  for (const w of Array.isArray(list) ? list : []) {
    const word = String(typeof w === 'string' ? w : w?.word || '').toUpperCase()
    if (!/^[A-Z]+$/.test(word)) continue
    const pts = typeof w === 'object' && Number.isFinite(w?.points) ? w.points : 10
    map.set(word, pts)
  }
  return map
}

/** dictionary = { has(lowercaseWord), words() } or null while it loads / when it failed to load. */
export function makeDictionary({ commonSet, common, valid5, extra }) {
  const has = (w) => commonSet.has(w) || (w.length === 5 && valid5.has(w)) || extra.has(w)
  return {
    has,
    *words() {
      yield* common
      for (const w of valid5) if (!commonSet.has(w)) yield w
      for (const w of extra) if (!commonSet.has(w) && !(w.length === 5 && valid5.has(w))) yield w
    },
  }
}

/**
 * Everything a puzzle can score: Map of UPPERCASE word -> points. Authored points win; every other
 * dictionary word gets wordPoints(). Blocked words and words the tiles cannot spell are excluded.
 */
export function buildValidWords({ letters, authored, dictionary }) {
  const out = new Map()
  const usable = (w) => w.length >= MIN_WORD && canForm(w, letters) && !isBlockedLetterSetWord(w)
  const dictUsable = (w) => usable(w) && hasVowel(w)
  for (const [word, pts] of authored) if (usable(word.toLowerCase())) out.set(word, pts)
  if (dictionary) {
    const max = letters.length
    for (const w of dictionary.words()) {
      if (w.length < MIN_WORD || w.length > max) continue
      const up = w.toUpperCase()
      if (!out.has(up) && dictUsable(w)) out.set(up, wordPoints(w))
    }
  }
  return out
}

/**
 * Judge one submission. found = array of UPPERCASE words already scored.
 * Returns { ok: true, word, points } or { ok: false, reason } where reason is
 * 'short' | 'letters' | 'duplicate' | 'notword' | 'loading'.
 */
export function judgeWord(raw, { letters, authored, dictionary, loading = false }, found = []) {
  const word = String(raw || '').toUpperCase()
  if (word.length < MIN_WORD) return { ok: false, reason: 'short' }
  if (!/^[A-Z]+$/.test(word) || !canForm(word, letters)) return { ok: false, reason: 'letters' }
  if (found.includes(word)) return { ok: false, reason: 'duplicate' }
  const lower = word.toLowerCase()
  if (isBlockedLetterSetWord(lower)) return { ok: false, reason: 'notword' }
  if (authored.has(word)) return { ok: true, word, points: authored.get(word) }
  if (dictionary && hasVowel(lower) && dictionary.has(lower)) return { ok: true, word, points: wordPoints(lower) }
  return { ok: false, reason: loading ? 'loading' : 'notword' }
}

/**
 * Medal targets. Owner default (2026-12-01): the puzzle's authored absolute targets are used as given and are
 * NOT raised when the complete word set is larger than the authored list (more words count now, so the medals
 * are a little easier; that is intended). Only a puzzle with no authored targets gets the fixed defaults.
 * `authoredTotal` and `total` are accepted for callers and ignored.
 */
export function computeTargets({ authoredTargets }) {
  const base = authoredTargets && Number.isFinite(authoredTargets.gold) ? authoredTargets : null
  if (!base) return { ...DEFAULT_TARGETS }
  return { bronze: base.bronze, silver: base.silver, gold: base.gold }
}

const parseLines = (raw) => {
  const out = []
  for (const line of String(raw).split(/\r?\n/)) {
    const w = line.trim().toLowerCase()
    if (w && /^[a-z]+$/.test(w)) out.push(w)
  }
  return out
}

/** Builds the dictionary from the three raw text files (kept separate from fetching so tests can feed files). */
export function dictionaryFromRaw({ commonRaw, valid5Raw, extraRaw = '' }) {
  const common = parseLines(commonRaw)
  return makeDictionary({
    commonSet: new Set(common),
    common,
    valid5: new Set(parseLines(valid5Raw).filter((w) => w.length === 5)),
    extra: new Set(parseLines(extraRaw)),
  })
}

let cached = null
/**
 * Lazy: fetched only when a Letter Set puzzle mounts (never in the main bundle). common_words.txt and
 * valid5.txt are the files the other word games already use, so the browser cache is shared with them.
 * The shared word/lib/wordLists.js is not used for parsing because it drops words its broad blocklist
 * matches by suffix (butter, spicy, spices, jerky); Letter Set applies its own exact-match blocklist.
 */
export function loadLetterSetDictionary(baseUrl = '/word_puzzles/', fetchImpl = globalThis.fetch) {
  if (cached) return cached
  const get = async (name, optional) => {
    try {
      const res = await fetchImpl(baseUrl + name)
      if (!res.ok) throw new Error(`Failed to load ${name} (${res.status})`)
      return await res.text()
    } catch (e) {
      if (optional) return '' // the extra word file is optional; the rest still works without it
      throw e
    }
  }
  cached = Promise.all([get('common_words.txt'), get('valid5.txt'), get('letter_set_more_words.txt', true)])
    .then(([commonRaw, valid5Raw, extraRaw]) => dictionaryFromRaw({ commonRaw, valid5Raw, extraRaw }))
    .catch((e) => {
      cached = null
      throw e
    })
  return cached
}

/**
 * Ends the round once. Used by both the timer running out and the Finish Early button, so both score the same way:
 * correct when at least one word was found, and the found words are the answer. `guard` is a ref ({ current }) that
 * stays true after the first call, so a second call (the timer firing after Finish, or React calling the timer's
 * updater twice) does nothing. Returns true only for the call that ended the round.
 */
export function finishRound(guard, foundWords, onAnswer) {
  if (guard.current) return false
  guard.current = true
  const words = [...foundWords]
  onAnswer(words.length > 0, words.join(', '))
  return true
}

/** The medal line in the Finish Early? confirmation, worded as on the Android game. */
export function earlyFinishMessage(found, targets) {
  if (found >= targets.gold) return '🥇 Gold level achieved! Amazing work!'
  if (found >= targets.silver) return '🥈 Silver level achieved! Going for gold?'
  if (found >= targets.bronze) return '🥉 Bronze level achieved! Want to continue?'
  return `Keep playing to reach bronze target (${targets.bronze} words)`
}
