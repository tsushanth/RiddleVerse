// Number Sequence ("What comes next?") data: one reader for every shape a stored row could come in, and a generator for
// the browser. Pure functions, no React, so tests can run them without a browser.
//
// Why the generator: as of 2026-12-21 the server has no numbersequence puzzles at all (Supabase `puzzles` has 0 rows of
// that type, /api/puzzles/daily returns [] at every level and /fetch-next-puzzle-ios says "No puzzles available"). The
// page then handed the component its empty placeholder puzzle and the component drew no numbers, only ", ?". The Android
// app has no server rows either: its Number Sequence is a different game (tap 1..N in order, LocalPuzzleGenerator.kt
// stores only {"numberCount": n}), so there is nothing to port for "What comes next?".
//
//   normalizeNumberSequence(puzzle) -> { sequence: number[] (3+ terms), answer: string } or null (not playable)
//   generateNumberSequence(level, rng) -> { sequence, answer, hint, rule }
//   playableNumberSequence(row, level, { rng, now, onUnreadable }) -> a puzzle the component can always draw
// Numbers are plain ("12", "-3", "1.5"); thousands separators are not read (a comma always separates terms).
import { parseJsonField } from './puzzleUtils.js'

/** A number as text with at most 2 decimals and no trailing zeros (same as storedShapes.formatNumber). */
const formatNumber = (n) => { const r = Math.round(n * 100) / 100; return String(Object.is(r, -0) ? 0 : r) }

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const SEQ_KEYS = ['sequence', 'numbers', 'terms', 'series', 'values', 'sequenceNumbers', 'numberSequence', 'items', 'question']
const ANSWER_KEYS = ['answer', 'nextNumber', 'next', 'nextTerm', 'correctAnswer', 'correct_answer', 'solution', 'missing']
const NESTED_KEYS = ['puzzle', 'data', 'content', 'payload']
const PLACEHOLDER = Symbol('placeholder')
const isPlaceholder = (s) => /^(\?+|_+|\.{2,}|…|x|n|blank|missing)$/i.test(s)

/** A whole token as a number ("12", "-3", "1.5"), a placeholder ("?", "_"), or null. */
function toTerm(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (isObj(v)) return toTerm(v.value ?? v.number ?? v.n ?? v.term ?? v.num)
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s) return null
  if (isPlaceholder(s)) return PLACEHOLDER
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(s)) return null
  return Number(s)
}

/** A list of terms, or text like "2, 4, 6, ?" / "2 4 6 _", to numbers. A trailing "?" is the blank and is dropped. */
function toSequence(raw) {
  let list = raw
  if (typeof list === 'string') {
    // prose before a colon ("What comes next: 2, 4, 6, ?") is not part of the series
    const tail = list.includes(':') ? list.slice(list.lastIndexOf(':') + 1) : list
    list = tail.split(/[\s,;]+/).filter(Boolean)
  }
  if (!Array.isArray(list)) return null
  const terms = list.map(toTerm)
  while (terms.length && terms[terms.length - 1] === PLACEHOLDER) terms.pop()
  // an unreadable token or a gap in the middle is a different puzzle ("fill the gap"), not "what comes next"
  if (terms.some((t) => t === null || t === PLACEHOLDER)) return null
  return terms.length >= 3 ? terms : null
}

function answerOf(...candidates) {
  for (const c of candidates) {
    if (c === undefined || c === null || c === '') continue
    if (isObj(c) || Array.isArray(c)) continue
    const n = toTerm(String(c))
    if (typeof n === 'number' && Number.isFinite(n)) return formatNumber(n)
  }
  return null
}

function readObject(q, depth = 0) {
  for (const k of SEQ_KEYS) {
    if (q[k] === undefined) continue
    const inner = typeof q[k] === 'string' && /^\s*[[{]/.test(q[k]) ? parseJsonField(q[k]) : q[k]
    const seq = isObj(inner) ? readObject(inner, depth + 1)?.sequence : toSequence(inner)
    if (seq) return { sequence: seq, answer: answerOf(...ANSWER_KEYS.map((a) => q[a]), ...(isObj(inner) ? ANSWER_KEYS.map((a) => inner[a]) : [])) }
  }
  if (depth < 2) {
    for (const k of NESTED_KEYS) {
      if (!isObj(q[k])) continue
      const r = readObject(q[k], depth + 1)
      if (r) return { ...r, answer: r.answer ?? answerOf(...ANSWER_KEYS.map((a) => q[a])) }
    }
  }
  return null
}

/**
 * Every shape a numbersequence row could have: question = [2,4,6] / "[2,4,6]" / "2, 4, 6, ?" / {sequence|numbers|terms|
 * series|values: [...] or "2, 4, 6"} / a JSON string of any of those (also double-encoded) / {puzzle: {...}}; terms can be
 * numbers, numeric strings or {value}. The answer comes from the answer column, else from the question's answer keys.
 * Null when there are fewer than 3 readable terms or no numeric answer: such a row is never shown.
 */
export function normalizeNumberSequence(puzzle) {
  if (!puzzle) return null
  const q = parseJsonField(puzzle.question)
  let found = null
  if (Array.isArray(q)) found = { sequence: toSequence(q), answer: null }
  else if (isObj(q)) found = readObject(q)
  else if (typeof q === 'string' || typeof q === 'number') found = { sequence: toSequence(String(q)), answer: null }
  if (!found || !found.sequence) return null
  const answer = answerOf(puzzle.answer, found.answer, isObj(q) ? q.answer : undefined)
  if (answer === null) return null
  return { sequence: found.sequence, answer }
}

/** True when the row carries any data of its own (not the page's empty placeholder puzzle). */
export function hasStoredData(puzzle) {
  const blank = (v) => v === undefined || v === null || v === '' || v === '{}' || v === '[]' || (isObj(v) && Object.keys(v).length === 0)
  return !!puzzle && !(blank(puzzle.question) && blank(puzzle.answer))
}

// ---------------------------------------------------------------------------------------------------------------------
// generator
// ---------------------------------------------------------------------------------------------------------------------
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1))
const pick = (rng, list) => list[Math.floor(rng() * list.length)]

/** Web level (1..5, Easy..Master) or a server label to a tier 0..4. */
export function sequenceTier(level) {
  if (typeof level === 'number' && Number.isFinite(level)) return Math.min(4, Math.max(0, Math.round(level) - 1))
  const s = String(level ?? '').trim().toLowerCase()
  if (/^\d+$/.test(s)) return Math.min(4, Math.max(0, parseInt(s, 10) - 1))
  return { easy: 0, medium: 1, hard: 2, expert: 3, master: 4 }[s] ?? 0
}

const SAME_GAP = 'The gap between neighbours is always the same.'
const TAKE_TURNS = 'Two different steps take turns.'
// Each rule returns `count + 1` terms; the last one is the answer. Hints name the kind of pattern, never the number.
const RULES = {
  add: (rng, count) => { const a = randInt(rng, 1, 20), d = randInt(rng, 2, 9); return { terms: Array.from({ length: count + 1 }, (_, i) => a + d * i), hint: SAME_GAP } },
  addBig: (rng, count) => { const a = randInt(rng, 5, 60), d = randInt(rng, 11, 25); return { terms: Array.from({ length: count + 1 }, (_, i) => a + d * i), hint: SAME_GAP } },
  subtract: (rng, count) => { const d = randInt(rng, 3, 9), a = d * (count + 1) + randInt(rng, 5, 40); return { terms: Array.from({ length: count + 1 }, (_, i) => a - d * i), hint: 'The numbers go down by the same amount each time.' } },
  double: (rng, count) => { const a = randInt(rng, 1, 5); return { terms: Array.from({ length: count + 1 }, (_, i) => a * 2 ** i), hint: 'Each number is a multiple of the one before.' } },
  triple: (rng, count) => { const a = randInt(rng, 1, 3); return { terms: Array.from({ length: count + 1 }, (_, i) => a * 3 ** i), hint: 'Each number is a multiple of the one before.' } },
  growingGap: (rng, count) => { const a = randInt(rng, 1, 10), d0 = randInt(rng, 1, 4), s = randInt(rng, 1, 3); const t = [a]; for (let i = 0; i < count; i++) t.push(t[i] + d0 + s * i); return { terms: t, hint: 'Look at the gaps: they grow by the same amount each step.' } },
  squares: (rng, count) => { const n = randInt(rng, 1, 6), c = pick(rng, [0, 0, 1, -1, 2]); return { terms: Array.from({ length: count + 1 }, (_, i) => (n + i) ** 2 + c), hint: c === 0 ? 'Think of numbers multiplied by themselves.' : 'Think of square numbers, shifted a little.' } },
  fibonacci: (rng, count) => { const t = [randInt(rng, 1, 5), randInt(rng, 1, 6)]; while (t.length < count + 1) t.push(t[t.length - 1] + t[t.length - 2]); return { terms: t, hint: 'Each number comes from the two before it.' } },
  alternate: (rng, count) => { const up = randInt(rng, 3, 9), down = randInt(rng, 1, up - 1), t = [randInt(rng, 5, 20)]; for (let i = 0; i < count; i++) t.push(i % 2 === 0 ? t[i] + up : t[i] - down); return { terms: t, hint: TAKE_TURNS } },
  doublePlus: (rng, count) => { const a = randInt(rng, 1, 4), c = pick(rng, [1, -1, 2, 3]); const t = [a]; for (let i = 0; i < count; i++) t.push(t[i] * 2 + c); return { terms: t, hint: 'Each number is the one before times something, plus or minus a little.' } },
  timesThenAdd: (rng, count) => { const k = randInt(rng, 2, 5), t = [randInt(rng, 1, 4)]; for (let i = 0; i < count; i++) t.push(i % 2 === 0 ? t[i] * 2 : t[i] + k); return { terms: t, hint: 'Two different steps take turns: one multiplies, one adds.' } },
  interleaved: (rng, count) => { const a = randInt(rng, 1, 10), da = randInt(rng, 2, 6), b = randInt(rng, 20, 40), db = randInt(rng, 1, 5); return { terms: Array.from({ length: count + 1 }, (_, i) => (i % 2 === 0 ? a + da * (i / 2) : b - db * ((i - 1) / 2))), hint: 'Two separate series are mixed together: look at every other number.' } },
  cubes: (rng, count) => { const n = randInt(rng, 1, 3); return { terms: Array.from({ length: count + 1 }, (_, i) => (n + i) ** 3), hint: 'Think of numbers multiplied by themselves twice.' } },
  triangular: (rng, count) => { const n = randInt(rng, 1, 5); return { terms: Array.from({ length: count + 1 }, (_, i) => ((n + i) * (n + i + 1)) / 2), hint: 'Look at the gaps: they go up by one each step.' } },
  tripleMinus: (rng, count) => { const a = randInt(rng, 2, 4), c = pick(rng, [1, 2]); const t = [a]; for (let i = 0; i < count; i++) t.push(t[i] * 3 - c); return { terms: t, hint: 'Each number is the one before times something, minus a little.' } },
  gapDoubles: (rng, count) => { const a = randInt(rng, 1, 10), d = randInt(rng, 1, 3); const t = [a]; for (let i = 0; i < count; i++) t.push(t[i] + d * 2 ** i); return { terms: t, hint: 'Look at the gaps: each one is a multiple of the gap before.' } },
}

// level -> rule names and how many terms are shown
const TIERS = [
  { rules: ['add', 'add', 'add', 'subtract', 'double'], shown: 5 },
  { rules: ['addBig', 'subtract', 'double', 'triple', 'growingGap'], shown: 5 },
  { rules: ['growingGap', 'squares', 'fibonacci', 'alternate', 'doublePlus', 'triangular'], shown: 5 },
  { rules: ['fibonacci', 'alternate', 'doublePlus', 'timesThenAdd', 'interleaved', 'cubes', 'gapDoubles'], shown: 6 },
  { rules: ['timesThenAdd', 'interleaved', 'cubes', 'tripleMinus', 'gapDoubles', 'squares', 'fibonacci'], shown: 6 },
]
export const SEQUENCE_TIMERS = ['1:30', '1:30', '2:00', '2:00', '2:30']

/** A "What comes next?" puzzle for the level: whole numbers only, never empty. */
export function generateNumberSequence(level, rng = Math.random) {
  const tier = TIERS[sequenceTier(level)]
  for (let attempt = 0; attempt < 20; attempt++) {
    const rule = pick(rng, tier.rules)
    const { terms, hint } = RULES[rule](rng, tier.shown)
    const ok = terms.length === tier.shown + 1 && terms.every((t) => Number.isInteger(t) && Math.abs(t) < 100000) && new Set(terms).size > 2
    if (ok) return { sequence: terms.slice(0, -1), answer: String(terms[terms.length - 1]), hint, rule }
  }
  return { sequence: [2, 4, 6, 8, 10], answer: '12', hint: SAME_GAP, rule: 'add' }
}

/**
 * The puzzle the page shows: the server row when it is readable (rewritten to {sequence} and a plain numeric answer), else a
 * generated one at the chosen level. A row that has data but cannot be read is reported through onUnreadable and skipped.
 */
export function playableNumberSequence(row, level, { rng = Math.random, now = Date.now(), onUnreadable } = {}) {
  const data = normalizeNumberSequence(row)
  if (data) {
    return { ...row, puzzleType: 'numbersequence', question: JSON.stringify({ sequence: data.sequence }), answer: data.answer, options: [] }
  }
  if (hasStoredData(row) && typeof onUnreadable === 'function') onUnreadable(row)
  const own = generateNumberSequence(level, rng)
  return {
    puzzleId: `local-numbersequence-${now}-${Math.floor(rng() * 1e6)}`,
    puzzleType: 'numbersequence',
    question: JSON.stringify({ sequence: own.sequence }),
    answer: own.answer,
    hint: own.hint,
    options: [],
    timer: SEQUENCE_TIMERS[sequenceTier(level)],
    difficulty: level,
    level,
    source: 'browser',
  }
}
