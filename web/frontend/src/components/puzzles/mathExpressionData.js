// Math Expression ("Solve it"): a browser generator, a checker for stored rows, and the answer check. Pure functions, no
// React, so tests run them without a browser.
//
// Why the generator: as of 2026-12-22 the server has no mathexpression puzzles. /api/puzzles/daily returns [] at every
// level and /fetch-next-puzzle-ios/mathexpression says "No puzzles available for this type"; the backend has no generator
// for this type and the Android app builds its own (different) drag-the-missing-piece game on the device. The page then
// handed the component its empty placeholder puzzle (question '', answer ''), so the expression card was blank and every
// answer was marked wrong.
//
//   evaluateExpression(text) -> { value, integerSteps } or null (unreadable)
//   generateMathExpression(level, rng) -> { expression, answer, hint }
//   playableMathExpression(row, level, { rng, now, onUnreadable }) -> a puzzle the component can always draw
//   parseNumberAnswer(text) -> number or null;  answersMatch(input, answer) -> boolean
// All generated answers are whole numbers of 0 or more, so the phone's numeric keypad (no minus key) can always type them.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** A number as text with at most 2 decimals and no trailing zeros. */
export const formatNumber = (n) => { const r = Math.round(n * 100) / 100; return String(Object.is(r, -0) ? 0 : r) }

// ---------------------------------------------------------------------------------------------------------------------
// evaluator (numbers, + - * / x × ÷ −, ^ and ², parentheses), so a stored row's answer can be checked and the generator's
// answer comes from the very text the player sees
// ---------------------------------------------------------------------------------------------------------------------
function tokenize(text) {
  const s = String(text).replace(/[−–—]/g, '-').replace(/[×xX·*]/g, '*').replace(/[÷:/]/g, '/').replace(/²/g, '^2').replace(/³/g, '^3')
  const tokens = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) { i++; continue }
    const num = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i))
    if (num) { tokens.push({ t: 'n', v: Number(num[0]) }); i += num[0].length; continue }
    if ('+-*/^()'.includes(c)) { tokens.push({ t: c }); i++; continue }
    if (c === '=' || c === '?') break // "3 + 4 = ?" ends the expression
    return null
  }
  return tokens
}

/** Value of an arithmetic expression, or null when it cannot be read. integerSteps: every step stayed a whole number. */
export function evaluateExpression(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return null
  const tokens = tokenize(text)
  if (!tokens || !tokens.length) return null
  let pos = 0
  let integerSteps = true
  const step = (v) => { if (!Number.isInteger(v)) integerSteps = false; return v }
  const peek = () => tokens[pos]
  function primary() {
    const tk = tokens[pos++]
    if (!tk) throw new Error('end')
    if (tk.t === 'n') return tk.v
    if (tk.t === '-') return -factor()
    if (tk.t === '+') return factor()
    if (tk.t === '(') { const v = sum(); if (tokens[pos++]?.t !== ')') throw new Error('paren'); return v }
    throw new Error('token')
  }
  function factor() { // ^ binds tighter than * / and is right-associative
    const base = primary()
    if (peek()?.t === '^') { pos++; return step(base ** factor()) }
    return base
  }
  function product() {
    let v = factor()
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = tokens[pos++].t
      const r = factor()
      if (op === '/' && r === 0) throw new Error('div0')
      v = step(op === '*' ? v * r : v / r)
    }
    return v
  }
  function sum() {
    let v = product()
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = tokens[pos++].t
      v = step(op === '+' ? v + product() : v - product())
    }
    return v
  }
  try {
    const value = sum()
    if (pos !== tokens.length || !Number.isFinite(value)) return null
    return { value, integerSteps }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// answer check
// ---------------------------------------------------------------------------------------------------------------------
/** "29", " 29.0 ", "-5", "−5", "1,250", "1 250", ".5" -> a number; anything else -> null. */
export function parseNumberAnswer(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null
  if (typeof text !== 'string') return null
  let s = text.trim().replace(/[−–—]/g, '-').replace(/\s+/g, '')
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '') // thousands separators
  else if (/^[+-]?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.') // decimal comma ("2,5")
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null
  return Number(s)
}

/**
 * True when the typed answer is the correct number. Whole-number answers must match exactly ("29.0" counts, "290" and "2.9"
 * do not); a decimal answer accepts the value rounded to 2 places ("3.33" for 3.333). Null when the answer is not a number.
 */
export function answersMatch(input, answer) {
  const want = parseNumberAnswer(String(answer ?? ''))
  if (want === null) return null
  const got = parseNumberAnswer(String(input ?? ''))
  if (got === null) return false
  if (Number.isInteger(want)) return got === want
  return Math.abs(got - want) <= 0.005 + 1e-9
}

// ---------------------------------------------------------------------------------------------------------------------
// generator
// ---------------------------------------------------------------------------------------------------------------------
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1))
const pick = (rng, list) => list[Math.floor(rng() * list.length)]

/** Web level (1..5, Easy..Master) or a server label to a tier 0..4. */
export function expressionTier(level) {
  if (typeof level === 'number' && Number.isFinite(level)) return Math.min(4, Math.max(0, Math.round(level) - 1))
  const s = String(level ?? '').trim().toLowerCase()
  if (/^\d+$/.test(s)) return Math.min(4, Math.max(0, parseInt(s, 10) - 1))
  return { easy: 0, medium: 1, hard: 2, expert: 3, master: 4 }[s] ?? 0
}

const ORDER = 'Multiply and divide before you add and subtract.'
const BRACKETS = 'Work out the brackets first, then multiply and divide, then add and subtract.'
const POWERS = 'Brackets first, then squares, then multiply and divide, then add and subtract.'

// Each template builds the text the player sees; the answer is evaluated from that text. Division is always built exact.
const TEMPLATES = [
  [ // Easy: one step
    (r) => `${randInt(r, 2, 30)} + ${randInt(r, 2, 30)}`,
    (r) => { const b = randInt(r, 2, 20); return `${b + randInt(r, 1, 25)} − ${b}` },
    (r) => `${randInt(r, 2, 10)} × ${randInt(r, 2, 10)}`,
    (r) => `${randInt(r, 5, 20)} + ${randInt(r, 2, 15)} − ${randInt(r, 1, 6)}`,
  ],
  [ // Medium: two steps, order of operations
    (r) => `${randInt(r, 2, 9)} × ${randInt(r, 2, 9)} + ${randInt(r, 1, 20)}`,
    (r) => `${randInt(r, 1, 20)} + ${randInt(r, 2, 9)} × ${randInt(r, 2, 9)}`,
    (r) => `${randInt(r, 3, 9)} × ${randInt(r, 3, 9)} − ${randInt(r, 1, 9)}`,
    (r) => { const b = randInt(r, 2, 9); return `${b * randInt(r, 2, 10)} ÷ ${b} + ${randInt(r, 1, 20)}` },
  ],
  [ // Hard: three steps with division
    (r) => { const b = randInt(r, 2, 9); return `${b * randInt(r, 2, 12)} ÷ ${b} + ${randInt(r, 2, 9)} × ${randInt(r, 2, 9)}` },
    (r) => { const d = randInt(r, 2, 9); return `${randInt(r, 4, 12)} × ${randInt(r, 3, 9)} − ${d * randInt(r, 2, 6)} ÷ ${d}` },
    (r) => `${randInt(r, 2, 9)} × ${randInt(r, 2, 9)} + ${randInt(r, 2, 9)} × ${randInt(r, 2, 9)}`,
    (r) => `${randInt(r, 20, 60)} − ${randInt(r, 2, 6)} × ${randInt(r, 2, 5)} + ${randInt(r, 1, 15)}`,
  ],
  [ // Expert: brackets
    (r) => `(${randInt(r, 2, 15)} + ${randInt(r, 2, 15)}) × ${randInt(r, 2, 9)} − ${randInt(r, 1, 20)}`,
    (r) => { const b = randInt(r, 1, 9); return `(${b + randInt(r, 2, 9)} − ${b}) × (${randInt(r, 2, 9)} + ${randInt(r, 2, 9)})` },
    (r) => { const d = randInt(r, 2, 6); const k = randInt(r, 2, 8) * d; const b = randInt(r, 1, k - 1); return `${randInt(r, 2, 9)} × (${b} + ${k - b}) ÷ ${d}` },
    (r) => { const d = randInt(r, 2, 9); return `${randInt(r, 20, 80)} − (${d * randInt(r, 2, 9)} ÷ ${d} + ${randInt(r, 2, 9)}) × ${randInt(r, 2, 3)}` },
  ],
  [ // Master: squares and nested brackets
    (r) => `(${randInt(r, 2, 9)} + ${randInt(r, 1, 6)})² − ${randInt(r, 2, 9)} × ${randInt(r, 2, 9)}`,
    (r) => { const e = randInt(r, 2, 9); const q = randInt(r, 2, 9); const t = e * q; const b = randInt(r, 2, 9); return `((${t + b} − ${b}) ÷ ${e} + ${randInt(r, 2, 9)}) × ${randInt(r, 2, 6)}` },
    (r) => `${randInt(r, 2, 12)}² + (${randInt(r, 10, 30)} − ${randInt(r, 2, 9)}) × ${randInt(r, 2, 6)}`,
    (r) => { const d = randInt(r, 2, 7); const a = randInt(r, 3, 9); return `(${a}² − ${a}) ÷ ${a - 1} × ${d} + ${randInt(r, 5, 40)}` },
    (r) => { const c = randInt(r, 2, 9); return `(${randInt(r, 3, 9)} × ${randInt(r, 2, 6)} − ${c * randInt(r, 2, 6)} ÷ ${c})² − ${randInt(r, 10, 99)}` },
  ],
]
const HINTS = [ORDER, ORDER, ORDER, BRACKETS, POWERS]
const LIMITS = [200, 300, 400, 1000, 5000]
export const EXPRESSION_TIMERS = ['1:30', '1:30', '2:00', '2:30', '3:00']

/** A "Solve it" puzzle for the level: a whole-number answer of 0 or more, every step a whole number, never empty. */
export function generateMathExpression(level, rng = Math.random) {
  const tier = expressionTier(level)
  for (let attempt = 0; attempt < 50; attempt++) {
    const expression = pick(rng, TEMPLATES[tier])(rng)
    const ev = evaluateExpression(expression)
    if (ev && ev.integerSteps && ev.value >= 0 && ev.value <= LIMITS[tier]) return { expression, answer: String(ev.value), hint: HINTS[tier] }
  }
  return { expression: '6 × 7 + 8', answer: '50', hint: ORDER }
}

// ---------------------------------------------------------------------------------------------------------------------
// the page's choice between a stored row and a generated puzzle
// ---------------------------------------------------------------------------------------------------------------------
const EXPR_KEYS = ['expression', 'equation', 'question', 'problem', 'text']
const ANSWER_KEYS = ['answer', 'result', 'correctAnswer', 'correct_answer', 'solution']

function textOf(v) {
  if (typeof v === 'number') return String(v)
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (/^[[{]/.test(s)) { try { return readFields(JSON.parse(s)) } catch { return null } }
  return s || null
}
function readFields(o) {
  if (!isObj(o)) return null
  for (const k of EXPR_KEYS) { const t = textOf(o[k]); if (t) return t }
  return null
}
function answerFrom(row, q) {
  for (const c of [row?.answer, ...(isObj(q) ? ANSWER_KEYS.map((k) => q[k]) : [])]) {
    const n = parseNumberAnswer(typeof c === 'number' ? c : String(c ?? ''))
    if (n !== null) return n
  }
  return null
}

/**
 * The row as { expression, answer } when it is a readable expression whose stored answer is its value (the stored answer
 * is not trusted on its own: a mismatch makes the row unplayable). Null otherwise.
 */
export function normalizeMathExpression(row) {
  if (!row) return null
  let q = row.question
  if (typeof q === 'string' && /^\s*[[{]/.test(q)) { try { q = JSON.parse(q) } catch { /* plain text */ } }
  const expression = isObj(q) ? readFields(q) : textOf(q)
  if (!expression) return null
  const shown = expression.replace(/\s*=\s*\?*\s*$/, '').trim()
  const ev = evaluateExpression(shown)
  if (!ev) return null
  const stored = answerFrom(row, q)
  if (stored !== null && Math.abs(stored - ev.value) > 0.005) return null
  return { expression: shown, answer: formatNumber(ev.value) }
}

/** True when the row carries any data of its own (not the page's empty placeholder puzzle). */
export function hasStoredData(row) {
  const blank = (v) => v === undefined || v === null || v === '' || v === '{}' || v === '[]' || (isObj(v) && Object.keys(v).length === 0)
  return !!row && !(blank(row.question) && blank(row.answer))
}

/**
 * The puzzle the page shows: the server row when it is a readable expression with the right answer, else one generated
 * for the chosen level. A row that has data but cannot be used is reported through onUnreadable and skipped.
 */
export function playableMathExpression(row, level, { rng = Math.random, now = Date.now(), onUnreadable } = {}) {
  const data = normalizeMathExpression(row)
  if (data) return { ...row, puzzleType: 'mathexpression', question: data.expression, answer: data.answer, options: [] }
  if (hasStoredData(row) && typeof onUnreadable === 'function') onUnreadable(row)
  const own = generateMathExpression(level, rng)
  return {
    puzzleId: `local-mathexpression-${now}-${Math.floor(rng() * 1e6)}`,
    puzzleType: 'mathexpression',
    question: own.expression,
    answer: own.answer,
    hint: own.hint,
    options: [],
    timer: EXPRESSION_TIMERS[expressionTier(level)],
    difficulty: level,
    level,
    source: 'browser',
  }
}
