// Tolerant readers for the shapes the backend really stores for a few games (the sweep in PR #178 compared them with the
// components). Pure functions, no React, so tests can run them without a browser.
//
//   normalizeStoredPuzzle(canonicalType, puzzle)
//     -> the puzzle the component expects (same puzzleId), or
//     -> null: the row cannot be played honestly (no usable answer); the renderer shows the friendly fallback.
//   For the math games an unusable row is blanked instead (question '' and answer ''), which makes the component build its
//   own local puzzle, exactly as it does when the page found no row.
//
// Stored shapes (web/backend/services/puzzleGeneration.js formatRandomizedPuzzleForStorage + storeJSONPuzzle default branch,
// which writes question = JSON.stringify(<whole formatted puzzle>) and answer = ''): parseJsonField unwraps that, so
// the inner keys and the wrapper's own `answer` are both visible on the parsed object.
import { parseJsonField } from './puzzleUtils'

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isBlank = (v) => v === undefined || v === null || v === '' || v === '{}' || v === '[]'
const blankPuzzle = (puzzle) => ({ ...puzzle, question: '', answer: '', hint: '', options: [] })

// ---------------------------------------------------------------------------------------------------------------------
// numbers
// ---------------------------------------------------------------------------------------------------------------------

/** "$1,234.50", "15%", "36 km", "3,5" -> number, or NaN. */
export function parseNumeric(v) {
  if (typeof v === 'number') return v
  if (v === undefined || v === null) return NaN
  let s = String(v).trim().replace(/^[$€£]\s*/, '').replace(/\s*%$/, '')
  if (/^\d{1,3}(,\d{3})+(\.\d+)?/.test(s)) s = s.replace(/,/g, '')
  else s = s.replace(',', '.')
  const m = s.match(/^[+-]?(?:\d+\.?\d*|\.\d+)/)
  return m ? Number(m[0]) : NaN
}

/** A number as text with at most 2 decimals and no trailing zeros: 22 -> "22", 241.4 -> "241.4". */
export function formatNumber(n) {
  const r = Math.round(n * 100) / 100
  return String(Object.is(r, -0) ? 0 : r)
}

const decimalsOf = (answer) => {
  const m = String(answer).trim().match(/\.(\d+)/)
  return m ? m[1].length : 0
}

/**
 * Compares typed text with a stored numeric answer by value. A whole-number answer must match exactly; an answer with d
 * decimals accepts anything that rounds to it (so 3.75 and 3.8 are both right for a stored "3.8"). The old string match
 * dropped the decimal point, so 1.5 passed for 15 and 100 for 1000.
 */
export function numericMatch(input, answer) {
  const a = parseNumeric(answer)
  const g = parseNumeric(input)
  if (!Number.isFinite(a) || !Number.isFinite(g)) return false
  const d = decimalsOf(answer)
  const tol = d === 0 ? 1e-9 : 0.5 * Math.pow(10, -d) + 1e-9
  return Math.abs(g - a) <= tol
}

/** Unit conversions accept answers within 5% (people use rounded factors), never less than 0.01. */
export function conversionMatch(input, answer) {
  const a = parseNumeric(answer)
  const g = parseNumeric(input)
  if (!Number.isFinite(a) || !Number.isFinite(g)) return false
  return Math.abs(g - a) <= Math.max(Math.abs(a) * 0.05, 0.01)
}

// ---------------------------------------------------------------------------------------------------------------------
// conversion
// ---------------------------------------------------------------------------------------------------------------------
const UNIT = {}
const unit = (dim, factor, ...names) => names.forEach((n) => { UNIT[n] = { dim, factor } })
unit('length', 1609.344, 'mile', 'miles', 'mi')
unit('length', 1000, 'kilometer', 'kilometers', 'kilometre', 'kilometres', 'km')
unit('length', 0.3048, 'foot', 'feet', 'ft')
unit('length', 1, 'meter', 'meters', 'metre', 'metres', 'm')
unit('length', 0.0254, 'inch', 'inches', 'in')
unit('length', 0.01, 'centimeter', 'centimeters', 'centimetre', 'centimetres', 'cm')
unit('length', 0.9144, 'yard', 'yards', 'yd')
unit('weight', 0.45359237, 'pound', 'pounds', 'lb', 'lbs')
unit('weight', 1, 'kilogram', 'kilograms', 'kg')
unit('weight', 0.028349523125, 'ounce', 'ounces', 'oz')
unit('weight', 0.001, 'gram', 'grams', 'g')
unit('weight', 1000, 'ton', 'tons', 'tonne', 'tonnes') // the backend's "tons" is 1000 kg
unit('volume', 3.785411784, 'gallon', 'gallons', 'gal')
unit('volume', 1, 'liter', 'liters', 'litre', 'litres', 'l')
unit('volume', 0.2365882365, 'cup', 'cups')
unit('volume', 0.001, 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'ml')
unit('volume', 0.946352946, 'quart', 'quarts', 'qt')
const TEMP = { celsius: 'c', '°c': 'c', c: 'c', fahrenheit: 'f', '°f': 'f', f: 'f' }
const unitKey = (u) => String(u || '').trim().toLowerCase()

/** value in `from` units -> value in `to` units, or null when either unit is unknown or they measure different things. */
export function convertValue(value, from, to) {
  const f = unitKey(from)
  const t = unitKey(to)
  if (!Number.isFinite(value)) return null
  if (TEMP[f] && TEMP[t]) {
    if (TEMP[f] === TEMP[t]) return value
    return TEMP[f] === 'c' ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9
  }
  if (UNIT[f] && UNIT[t] && UNIT[f].dim === UNIT[t].dim) return (value * UNIT[f].factor) / UNIT[t].factor
  return null
}

const titleCase = (s) => String(s).trim().replace(/^./, (c) => c.toUpperCase())

// Stored: {value1,unit1,value2,unit2,comparison:'equal'|'not equal',difficulty,hint}, answer "placeholder". The truth is in
// the units: value1 unit1 converted to unit2. value2 is only trusted when the row says it is equal and the units are unknown.
function adaptConversion(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return undefined // plain text prompt: the component's own text form
  if (q.value !== undefined && q.from !== undefined) return undefined // the component's own shape
  const v1 = parseNumeric(q.value1)
  if (!Number.isFinite(v1) || !q.unit1 || !q.unit2) return false
  let answer = convertValue(v1, q.unit1, q.unit2)
  if (answer === null) {
    const v2 = parseNumeric(q.value2)
    if (unitKey(q.comparison) === 'equal' && Number.isFinite(v2)) answer = v2
    else return false
  }
  let hint = ''
  const one = convertValue(1, q.unit1, q.unit2)
  if (TEMP[unitKey(q.unit1)] && TEMP[unitKey(q.unit2)] && TEMP[unitKey(q.unit1)] !== TEMP[unitKey(q.unit2)]) {
    hint = TEMP[unitKey(q.unit1)] === 'c' ? 'Fahrenheit = Celsius x 9/5 + 32' : 'Celsius = (Fahrenheit - 32) x 5/9'
  } else if (one !== null && one !== 1) {
    hint = `1 ${q.unit1} = ${Number(one.toPrecision(5))} ${q.unit2}`
  }
  return {
    question: JSON.stringify({ value: v1, from: String(q.unit1), to: String(q.unit2), label: `${titleCase(q.unit1)} to ${titleCase(q.unit2)}` }),
    answer: formatNumber(answer),
    hint,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// the rest of the math family (stored type name equals the web key, so these rows can be served)
// ---------------------------------------------------------------------------------------------------------------------
const firstProblem = (q, n) => {
  const list = isObj(q) ? q.problems : null
  if (!Array.isArray(list)) return null
  for (const p of list) {
    if (Array.isArray(p) && p.length >= 2) {
      const nums = p.slice(0, n).map(parseNumeric)
      if (nums.every(Number.isFinite)) return nums
    }
  }
  return null
}

// Stored: {numbers:[..], average, ...}. The average is recomputed from the numbers.
function adaptAverage(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return undefined
  if (!Array.isArray(q.numbers)) return false
  const nums = q.numbers.map(parseNumeric)
  if (nums.length < 2 || !nums.every(Number.isFinite)) return false
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length
  return { question: `Find the average of [${nums.join(', ')}]`, answer: formatNumber(avg) }
}

// Stored: {problems:[[dividend, divisor, quotient], ...]} (several problems); the web asks one, the first usable.
function adaptDivision(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return undefined
  const p = firstProblem(q, 2)
  if (!p || p[1] === 0) return false
  return { question: `${p[0]} ÷ ${p[1]} = ?`, answer: formatNumber(p[0] / p[1]) }
}

// Stored: {problems:[[minuend, subtrahend, difference], ...]}
function adaptSubtraction(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return undefined
  const p = firstProblem(q, 2)
  if (!p) return false
  return { question: `${p[0]} - ${p[1]} = ?`, answer: formatNumber(p[0] - p[1]) }
}

// small deterministic generator so the same row always shows the same options
function seededRandom(seed) {
  let h = 2166136261
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return () => {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Stored: question = JSON array of numbers (or {numbers}), answer = their sum, options [] -> a sum with four choices.
function adaptEstimation(puzzle) {
  const q = parseJsonField(puzzle.question)
  // parseJsonField spreads a wrapped array into numeric keys ({"0": 23.47, "1": 18.9, ..., answer, hint}), so read those too
  const keyed = isObj(q) && '0' in q ? Object.keys(q).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => q[k]) : null
  const list = Array.isArray(q) ? q : isObj(q) && Array.isArray(q.numbers) ? q.numbers : keyed
  if (!list) return undefined
  const nums = list.map(parseNumeric)
  if (nums.length < 2 || !nums.every(Number.isFinite)) return false
  const sum = nums.reduce((a, b) => a + b, 0)
  const answer = formatNumber(sum)
  const rnd = seededRandom(puzzle.puzzleId || answer)
  const pool = [0.8, 0.9, 1.1, 1.2, 0.75, 1.25, 0.7, 1.3].map((f) => formatNumber(Math.abs(sum) < 1 ? sum + (f - 1) * 10 : sum * f))
  const picked = new Set([answer])
  for (const cand of pool.sort(() => rnd() - 0.5)) {
    if (picked.size >= 4) break
    picked.add(cand)
  }
  const options = [...picked].sort((a, b) => Number(a) - Number(b))
  return { question: nums.join(' + '), answer, options }
}

const SIDE = { left: '>', right: '<', equal: '=' }
// Stored: {sequence:[{leftValue:'7 + 9', rightValue:'12 + 3', leftNumeric, rightNumeric, correctAnswer:'left'|'right'|'equal'}, ...]}
// (8-15 pairs); the web plays one pair per puzzle, the first usable.
function adaptComparison(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return undefined
  if (q.left !== undefined || q.expression1 !== undefined) return undefined // the component's own shape
  if (!Array.isArray(q.sequence)) return false
  for (const pair of q.sequence) {
    if (!isObj(pair) || !pair.leftValue || !pair.rightValue) continue
    const l = parseNumeric(pair.leftNumeric)
    const r = parseNumeric(pair.rightNumeric)
    let symbol
    if (Number.isFinite(l) && Number.isFinite(r)) symbol = Math.abs(l - r) < 0.001 ? '=' : l > r ? '>' : '<'
    else symbol = SIDE[unitKey(pair.correctAnswer)]
    if (!symbol) continue
    return { question: JSON.stringify({ left: String(pair.leftValue), right: String(pair.rightValue) }), answer: symbol }
  }
  return false
}

const GUARDS = {
  conversion: (p) => Number.isFinite(parseNumeric(p.answer)),
  average: (p) => Number.isFinite(parseNumeric(p.answer)),
  division: (p) => Number.isFinite(parseNumeric(p.answer)),
  subtraction: (p) => Number.isFinite(parseNumeric(p.answer)),
  mathestimation: (p) => Array.isArray(p.options) && p.options.length >= 2 && p.options.some((o) => String(o).trim() === String(p.answer).trim()),
  mathcomparison: (p) => ['<', '=', '>'].includes(String(p.answer).trim()),
}

// ---------------------------------------------------------------------------------------------------------------------
// memory games
// ---------------------------------------------------------------------------------------------------------------------
const textOf = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
const listOf = (v) => {
  const p = parseJsonField(v)
  return Array.isArray(p) ? p : null
}

/** The correct items of a Memory Story, from the answer column or (the stored rows keep it there) the question's correctItems. */
export function memoryStoryCorrectItems(puzzle) {
  const q = parseJsonField(puzzle.question)
  const sources = [listOf(puzzle.answer), isObj(q) ? listOf(q.correctItems) : null, isObj(q) ? listOf(q.answer) : null, listOf(puzzle.correct_option)]
  for (const s of sources) {
    const items = (s || []).filter((x) => typeof x === 'string' && textOf(x))
    if (items.length) return items
  }
  return []
}

/** Right when at least half of the correct items are picked and the wrong picks are not more than half the correct count. */
export function gradeMemoryStory(selected, correctItems) {
  const correct = new Set((correctItems || []).map(textOf).filter(Boolean))
  if (correct.size === 0) return false // nothing to check against: never pass by default
  const picks = [...new Set((selected || []).map(textOf).filter(Boolean))]
  const right = picks.filter((s) => correct.has(s)).length
  const wrong = picks.length - right
  return right >= Math.ceil(correct.size * 0.5) && wrong <= Math.floor(correct.size * 0.5)
}

export const isCorrectStoryOption = (option, correctItems) => {
  const t = textOf(option)
  return !!t && (correctItems || []).some((c) => textOf(c) === t)
}

function adaptMemoryStory(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return false
  const story = q.storyCard || q.story || q.text || q.passage
  const options = Array.isArray(q.options) && q.options.length ? q.options : puzzle.options
  const items = memoryStoryCorrectItems(puzzle)
  if (!story || !Array.isArray(options) || options.length < 2 || items.length === 0) return false
  if (!items.some((i) => options.some((o) => textOf(o) === textOf(i)))) return false // the player could never pick a right one
  return { answer: JSON.stringify(items) }
}

const screenNumbers = (s) => {
  if (Array.isArray(s)) return s
  if (isObj(s)) return s.numbers || s.values || (s.value !== undefined ? [s.value] : [])
  return []
}

// Stored: question.sequence[{screenNumber, numbers:[a,b], linkingNumber, isFirstScreen}], answer.linkingNumbers[{screenNumber, linkingNumber}]
// (answer column ''). The linking number of screen n is the one it shares with screen n-1.
function adaptMemoryPair(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return false
  const raw = q.screens || q.questionSequence || q.sequence
  if (!Array.isArray(raw) || raw.length < 2) return false
  const screens = raw.map(screenNumbers)
  if (screens.some((s) => !Array.isArray(s) || s.length === 0)) return false
  const a = parseJsonField(puzzle.answer)
  const inner = parseJsonField(q.answer)
  const stored = isObj(inner) ? inner : isObj(a) ? a : null
  const storedLinks = stored && Array.isArray(stored.linkingNumbers) ? stored.linkingNumbers : []
  const answers = []
  for (let i = 1; i < screens.length; i++) {
    const shared = screens[i].filter((n) => screens[i - 1].some((m) => String(m) === String(n)))
    const own = isObj(raw[i]) ? raw[i].linkingNumber : undefined
    const fromAnswer = storedLinks.find((l) => isObj(l) && Number(l.screenNumber) === i + 1)?.linkingNumber
    let pick
    if (shared.length === 1) pick = shared[0]
    else if (own !== undefined && own !== null && shared.some((n) => String(n) === String(own))) pick = own
    else if (fromAnswer !== undefined && fromAnswer !== null && shared.some((n) => String(n) === String(fromAnswer))) pick = fromAnswer
    if (pick === undefined) return false
    answers.push(pick)
  }
  return {
    question: JSON.stringify({ screens, instructions: q.instructions }),
    answer: JSON.stringify({ correctAnswers: answers }),
  }
}

const itemName = (i) => (isObj(i) ? i.name || i.id || i.text : i)

// Stored (AI JSON): items[{id, name, partNumber, correctOrder}]; the answer column is '' or unknown. The order is items sorted by correctOrder.
function adaptMemorySequencing(puzzle) {
  const q = parseJsonField(puzzle.question)
  if (!isObj(q)) return false
  const items = Array.isArray(q.items) ? q.items : []
  if (items.length < 2) return false
  const names = items.map(itemName)
  if (names.some((n) => typeof n !== 'string' || !n.trim())) return false
  let order = null
  if (items.every((i) => isObj(i) && Number.isFinite(parseNumeric(i.correctOrder)))) {
    order = items.map((i, idx) => ({ n: itemName(i), o: parseNumeric(i.correctOrder), idx })).sort((x, y) => x.o - y.o || x.idx - y.idx).map((x) => x.n)
  } else {
    const a = parseJsonField(puzzle.answer)
    const given = Array.isArray(a) ? a : isObj(a) ? a.correctOrder || a.sequence : null
    const have = new Set(names.map(textOf))
    if (Array.isArray(given) && given.length === names.length && given.every((g) => have.has(textOf(g)))) order = given.map(String)
  }
  if (!order || new Set(order.map(textOf)).size !== order.length) return false
  return { answer: JSON.stringify(order) }
}

/** Memory Previous Pair: one typed linking number per screen pair; at least half right passes, and nothing to check never passes. */
export function gradeLinkingAnswers(userAnswers, correctAnswers) {
  const total = (correctAnswers || []).length
  let correct = 0
  ;(userAnswers || []).forEach((a, i) => { if (i < total && String(a).trim() === String(correctAnswers[i]).trim()) correct++ })
  return { correct, total, passed: total > 0 && correct >= Math.ceil(total * 0.5) }
}

/** Memory Sequencing: items in the player's order against the correct order, by position; at least half in place passes. */
export function gradeOrder(userOrder, correctOrder) {
  const total = (correctOrder || []).length
  let correct = 0
  ;(userOrder || []).forEach((item, i) => { if (i < total && textOf(item) === textOf(correctOrder[i])) correct++ })
  return { correct, total, passed: total > 0 && correct >= Math.ceil(total * 0.5) }
}

// ---------------------------------------------------------------------------------------------------------------------
const ADAPTERS = {
  conversion: adaptConversion,
  average: adaptAverage,
  division: adaptDivision,
  subtraction: adaptSubtraction,
  mathestimation: adaptEstimation,
  mathcomparison: adaptComparison,
  memorystory: adaptMemoryStory,
  memorypreviouspair: adaptMemoryPair,
  memorysequencing: adaptMemorySequencing,
}
const MEMORY = new Set(['memorystory', 'memorypreviouspair', 'memorysequencing'])

/** True for games this module reads (the renderer only calls it for these). */
export const readsStoredShape = (canonical) => Object.prototype.hasOwnProperty.call(ADAPTERS, canonical)

export function normalizeStoredPuzzle(canonical, puzzle) {
  const adapter = ADAPTERS[canonical]
  if (!adapter || !puzzle) return puzzle
  const memory = MEMORY.has(canonical)
  // No question and no answer: the page's empty fallback. Math games build a local puzzle; memory games have none.
  if (isBlank(puzzle.question) && isBlank(puzzle.answer)) return memory ? null : puzzle
  let fields
  try { fields = adapter(puzzle) } catch { fields = false }
  if (fields === false) return memory ? null : blankPuzzle(puzzle)
  const out = fields === undefined ? puzzle : { ...puzzle, ...fields, options: fields.options ?? puzzle.options }
  if (!memory && GUARDS[canonical] && !GUARDS[canonical](out)) return blankPuzzle(puzzle)
  return out
}
