// Math Crossword: port of the phone's MathCrosswordGenerator.kt + the checks in AdaptiveMathCrosswordPuzzleScreen.kt.
// Equations of five cells (a op b = result) cross each other on a grid. Some numbers and operators are hidden; the player
// fills them from a pool that also holds distractors. The puzzle is solved when every cell is filled and every equation
// is true (like the phone, any filling that makes all equations true is accepted, not only the generated one).
import { randInt, pick, shuffled, tierOf } from './rng.js'

// Phone generator settings (maxEquations, maxValue, distractorMultiplier, operatorRemovalChance) and the phone's time limit.
// Web Easy = phone "easy", Medium = the phone default (its Beginner/Expert path), Hard = phone "medium", Expert = phone
// "hard", Master = one step beyond.
export const TIERS = [
  { name: 'Easy', maxEquations: 5, maxValue: 15, distractors: 2, opRemoval: 0.2, seconds: 480 },
  { name: 'Medium', maxEquations: 6, maxValue: 20, distractors: 2, opRemoval: 0.3, seconds: 600 },
  { name: 'Hard', maxEquations: 8, maxValue: 25, distractors: 3, opRemoval: 0.35, seconds: 720 },
  { name: 'Expert', maxEquations: 12, maxValue: 40, distractors: 4, opRemoval: 0.5, seconds: 900 },
  { name: 'Master', maxEquations: 14, maxValue: 60, distractors: 4, opRemoval: 0.6, seconds: 1080 },
]

const OPS = ['+', '-', '*', '/']
const MAX_SPAN = 12

export const isOperator = (v) => OPS.includes(v)

function values(eq) {
  return [String(eq.a), eq.op, String(eq.b), '=', String(eq.res)]
}
function cellsOf(eq) {
  return [0, 1, 2, 3, 4].map((i) => (eq.h ? [eq.r, eq.c + i] : [eq.r + i, eq.c]))
}
function fixedFlags(eq) {
  return [eq.miss !== 0, eq.miss !== 1, eq.miss !== 2, true, eq.miss !== 4]
}

export function evaluate(a, op, b) {
  switch (op) {
    case '+': return a + b
    case '-': return a - b
    case '*': return a * b
    case '/': return b !== 0 && a % b === 0 ? a / b : NaN
    default: return NaN
  }
}

function isValidEq(eq) {
  const r = evaluate(eq.a, eq.op, eq.b)
  return r === eq.res && eq.res > 0 && eq.a > 0 && eq.b > 0
}

function factors(n) {
  const out = []
  for (let i = 1; i <= Math.floor(Math.sqrt(n)); i++) {
    if (n % i === 0) {
      out.push(i)
      if (i !== n / i && n / i <= 20) out.push(n / i)
    }
  }
  return out.filter((f) => f > 1 && f <= 20)
}

function bounds(eqs) {
  let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity
  for (const eq of eqs) for (const [r, c] of cellsOf(eq)) {
    minR = Math.min(minR, r); maxR = Math.max(maxR, r); minC = Math.min(minC, c); maxC = Math.max(maxC, c)
  }
  return { minR, maxR, minC, maxC, w: eqs.length ? maxC - minC + 1 : 0, h: eqs.length ? maxR - minR + 1 : 0 }
}

// Chooses which index is hidden, the phone way: the fixed (shared) index is never hidden, the operator only sometimes.
function missingFrom(rng, list, opRemoval, fallback) {
  const l = [...list]
  if (rng() > opRemoval) {
    const i = l.indexOf(1)
    if (i >= 0) l.splice(i, 1)
  }
  return l.length ? pick(rng, l) : fallback
}

function simpleEquation(rng, maxValue, opRemoval) {
  const op = pick(rng, ['+', '-', '*'])
  let a, b, res
  if (op === '+') {
    const m = Math.max(2, Math.floor(maxValue / 2))
    a = randInt(rng, 1, m); b = randInt(rng, 1, m); res = a + b
  } else if (op === '-') {
    const m = Math.max(2, Math.floor(maxValue / 2))
    res = randInt(rng, 1, m); b = randInt(rng, 1, Math.min(res, m)); a = res + b
  } else {
    const m = Math.max(2, Math.min(12, maxValue))
    a = randInt(rng, 1, m); b = randInt(rng, 1, Math.max(1, Math.floor(maxValue / a))); res = a * b
  }
  const idx = [0, 2, 4]
  if (rng() < opRemoval) idx.push(1)
  return { r: 0, c: 0, h: true, a, op, b, res, miss: pick(rng, idx) }
}

function withOperand1(rng, a, maxValue, r, c, h, opRemoval) {
  for (const op of shuffled(rng, ['+', '-', '*'])) {
    let b, res
    if (op === '+') {
      const m = Math.max(1, Math.min(maxValue - a, Math.floor(maxValue / 2)))
      if (m <= 1) continue
      b = randInt(rng, 1, Math.max(2, m)); res = a + b
    } else if (op === '-') {
      const m = Math.max(1, Math.min(a, Math.floor(maxValue / 2)))
      if (m <= 1) continue
      b = randInt(rng, 1, Math.max(2, m)); res = a - b
    } else {
      if (a === 0) continue
      const m = Math.max(1, Math.min(Math.floor(maxValue / a), 12))
      if (m <= 1) continue
      b = randInt(rng, 1, Math.max(2, m)); res = a * b
    }
    if (res <= 0 || res > maxValue) continue
    return { r, c, h, a, op, b, res, miss: missingFrom(rng, [1, 2, 4], opRemoval, 2) }
  }
  return null
}

function withOperator(rng, op, maxValue, r, c, h) {
  let a, b, res
  if (op === '+') {
    const m = Math.max(2, Math.floor(maxValue / 2))
    a = randInt(rng, 1, m); b = randInt(rng, 1, m); res = a + b
  } else if (op === '-') {
    res = randInt(rng, 1, Math.max(2, Math.max(1, Math.floor(maxValue / 2))))
    b = randInt(rng, 1, Math.max(1, Math.min(res, Math.floor(maxValue / 2)))); a = res + b
  } else if (op === '*') {
    a = randInt(rng, 1, Math.max(2, Math.min(12, maxValue)))
    b = randInt(rng, 1, Math.max(1, Math.floor(maxValue / a))); res = a * b
  } else if (op === '/') {
    res = randInt(rng, 1, Math.max(2, maxValue))
    const f = factors(res)
    if (!f.length) return null
    b = pick(rng, f); a = res * b
  } else return null
  if (a <= 0 || b <= 0 || res <= 0 || res > maxValue) return null
  return { r, c, h, a, op, b, res, miss: pick(rng, [0, 2, 4]) }
}

function withOperand2(rng, b, maxValue, r, c, h, opRemoval) {
  for (const op of shuffled(rng, ['+', '-', '*'])) {
    let a, res
    if (op === '+') {
      const m = Math.max(1, Math.min(maxValue - b, Math.floor(maxValue / 2)))
      if (m <= 1) continue
      a = randInt(rng, 1, Math.max(2, m)); res = a + b
    } else if (op === '-') {
      const m = Math.max(b + 1, Math.min(maxValue, b + Math.floor(maxValue / 2)))
      if (m <= b) continue
      a = randInt(rng, b + 1, Math.max(b + 2, m)); res = a - b
    } else {
      if (b === 0) continue
      const m = Math.max(1, Math.min(Math.floor(maxValue / b), 12))
      if (m <= 1) continue
      a = randInt(rng, 1, Math.max(2, m)); res = a * b
    }
    if (res <= 0 || res > maxValue || a <= 0) continue
    return { r, c, h, a, op, b, res, miss: missingFrom(rng, [0, 1, 4], opRemoval, 0) }
  }
  return null
}

function withResult(rng, res, maxValue, r, c, h, opRemoval) {
  for (const op of shuffled(rng, ['+', '-', '*'])) {
    let a, b
    if (op === '+') {
      if (res <= 1) continue
      const m = Math.min(res - 1, maxValue)
      if (m <= 1) continue
      a = randInt(rng, 1, Math.max(2, m)); b = res - a
    } else if (op === '-') {
      const m = Math.max(1, Math.min(maxValue - res, res))
      if (m <= 1) continue
      b = randInt(rng, 1, Math.max(2, m)); a = res + b
    } else {
      const f = factors(res)
      if (!f.length) continue
      a = pick(rng, f); b = res / a
    }
    if (a <= 0 || b <= 0 || a > maxValue || b > maxValue) continue
    return { r, c, h, a, op, b, res, miss: missingFrom(rng, [0, 1, 2], opRemoval, 0) }
  }
  return null
}

function conflicts(eq, occupied) {
  const v = values(eq)
  return cellsOf(eq).some(([r, c], i) => {
    const e = occupied.get(`${r},${c}`)
    return e !== undefined && e !== v[i]
  })
}

// Not in the phone generator: a new equation may only cross existing ones. Lying along one of the same direction (which the
// phone allowed) stacked two identical equations on the same cells or hid one inside another.
function overlapsSameDirection(eq, eqs) {
  const mine = new Set(cellsOf(eq).map(([r, c]) => `${r},${c}`))
  return eqs.some((e) => e.h === eq.h && cellsOf(e).some(([r, c]) => mine.has(`${r},${c}`)))
}

function intersecting(rng, eqs, occupied, maxValue, opRemoval) {
  for (let attempt = 0; attempt < 75; attempt++) {
    for (const target of shuffled(rng, eqs)) {
      for (const ti of shuffled(rng, [0, 1, 2, 4])) {
        const tv = values(target)[ti]
        const [ir, ic] = target.h ? [target.r, target.c + ti] : [target.r + ti, target.c]
        const h = !target.h
        for (const ni of shuffled(rng, [0, 1, 2, 4])) {
          const r = h ? ir : ir - ni
          const c = h ? ic - ni : ic
          const n = Number(tv)
          let eq = null
          if (ni === 0) eq = Number.isInteger(n) ? withOperand1(rng, n, maxValue, r, c, h, opRemoval) : null
          else if (ni === 1) eq = isOperator(tv) ? withOperator(rng, tv, maxValue, r, c, h) : null
          else if (ni === 2) eq = Number.isInteger(n) ? withOperand2(rng, n, maxValue, r, c, h, opRemoval) : null
          else eq = Number.isInteger(n) ? withResult(rng, n, maxValue, r, c, h, opRemoval) : null
          if (eq && isValidEq(eq) && !conflicts(eq, occupied) && !overlapsSameDirection(eq, eqs)) {
            const b = bounds([...eqs, eq])
            if (b.w <= MAX_SPAN && b.h <= MAX_SPAN) return eq
          }
        }
      }
    }
  }
  return null
}

function buildEquations(rng, tier) {
  const { maxEquations, maxValue, opRemoval } = tier
  const first = simpleEquation(rng, maxValue, opRemoval)
  if (!isValidEq(first)) return []
  const eqs = [first]
  const occupied = new Map()
  const occupy = (eq) => values(eq).forEach((v, i) => { const [r, c] = cellsOf(eq)[i]; occupied.set(`${r},${c}`, v) })
  occupy(first)
  let attempts = 0
  while (eqs.length < maxEquations && attempts < 100) {
    attempts++
    const eq = intersecting(rng, eqs, occupied, maxValue, opRemoval)
    if (eq) {
      eqs.push(eq)
      occupy(eq)
      const b = bounds(eqs)
      if (b.w > MAX_SPAN || b.h > MAX_SPAN) break
      attempts = 0
    }
  }
  return eqs
}

const kindOf = (v) => (isOperator(v) ? 'operator' : v === '=' ? 'equals' : /^\d+$/.test(v) ? 'number' : 'empty')

// Phone applySmartRemoval: hide more values while every equation keeps at least two visible numbers/operators.
function smartRemoval(grid, eqs) {
  const eqCells = eqs.map((eq) => cellsOf(eq).map(([r, c], i) => ({ r, c, i, value: values(eq)[i], key: `${r},${c}` })).filter((x) => x.i !== 3))
  const usage = new Map()
  for (const cells of eqCells) for (const x of cells) usage.set(x.key, (usage.get(x.key) || 0) + 1)
  const isX = (key) => (usage.get(key) || 0) > 1
  const visible = (x) => { const g = grid[x.r][x.c]; return g.fixed && (g.kind === 'number' || g.kind === 'operator') }
  const allKeepTwo = () => eqCells.every((cells) => cells.filter(visible).length >= 2)

  for (let n = 0; n < 50; n++) {
    const cand = []
    for (const cells of eqCells) for (const x of cells) if (visible(x)) cand.push(x)
    if (!cand.length) break
    cand.sort((p, q) => {
      if (isX(p.key) !== isX(q.key)) return isX(p.key) ? 1 : -1
      return (parseInt(p.value, 10) || 0) - (parseInt(q.value, 10) || 0)
    })
    let removed = false
    for (const x of cand) {
      const g = grid[x.r][x.c]
      grid[x.r][x.c] = { ...g, fixed: false, value: '' }
      if (allKeepTwo()) { removed = true; break }
      grid[x.r][x.c] = g
    }
    if (!removed) break
  }
}

function numberDistractors(rng, correct, multiplier, maxValue) {
  const set = new Set()
  const correctSet = new Set(correct)
  const nums = correct.map(Number)
  for (const n of nums) for (const o of [-3, -2, -1, 1, 2, 3]) {
    const d = n + o
    if (d > 0 && d <= maxValue && !correctSet.has(String(d))) set.add(String(d))
  }
  for (const x of nums) for (const y of nums) {
    for (const r of [x + y, Math.abs(x - y), x * y, y !== 0 && x % y === 0 ? x / y : null]) {
      if (r !== null && r > 0 && r <= maxValue && !correctSet.has(String(r))) set.add(String(r))
    }
  }
  for (let i = 0; i < multiplier * correct.length; i++) {
    const r = randInt(rng, 1, maxValue)
    if (!correctSet.has(String(r))) set.add(String(r))
  }
  return [...set].slice(0, multiplier * correct.length)
}

function operatorDistractors(rng, correct, multiplier) {
  const correctSet = new Set(correct)
  const pool = OPS.filter((o) => !correctSet.has(o))
  const out = []
  for (let i = 0; i < multiplier * correct.length; i++) if (pool.length) out.push(pick(rng, pool))
  return out
}

const countMap = (list) => list.reduce((m, v) => ({ ...m, [v]: (m[v] || 0) + 1 }), {})

/**
 * Builds one puzzle. Returns { rows, cols, grid, equations, numbers, operators, tier } where grid[r][c] is
 * { kind: 'blocked'|'number'|'operator'|'equals', fixed, value (shown), solution }, equations hold their grid cells,
 * and numbers / operators are the pool as { value: count }.
 */
export function generateMathCrossword(difficulty, rng = Math.random) {
  const tier = TIERS[tierOf(difficulty)]
  let eqs = []
  for (let tries = 0; tries < 20 && eqs.length < 2; tries++) eqs = buildEquations(rng, tier)

  const b = bounds(eqs)
  const rows = b.h, cols = b.w
  const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ kind: 'blocked', fixed: true, value: '', solution: '' })))
  const placed = eqs.map((eq) => ({ ...eq, r: eq.r - b.minR, c: eq.c - b.minC }))
  for (const eq of placed) {
    const v = values(eq)
    const f = fixedFlags(eq)
    cellsOf(eq).forEach(([r, c], i) => {
      grid[r][c] = { kind: kindOf(v[i]), fixed: f[i], value: f[i] ? v[i] : '', solution: v[i] }
    })
  }
  smartRemoval(grid, placed)

  const missingNumbers = []
  const missingOps = []
  for (const row of grid) for (const g of row) {
    if (g.kind === 'blocked' || g.fixed) continue
    if (g.kind === 'number') missingNumbers.push(g.solution)
    else if (g.kind === 'operator') missingOps.push(g.solution)
  }
  const numbers = countMap(shuffled(rng, [...missingNumbers, ...numberDistractors(rng, missingNumbers, tier.distractors, tier.maxValue)]))
  const operators = countMap(shuffled(rng, [...missingOps, ...operatorDistractors(rng, missingOps, tier.distractors)]))
  const equations = placed.map((eq) => ({ cells: cellsOf(eq), text: `${eq.a} ${eq.op} ${eq.b} = ${eq.res}` }))
  return { rows, cols, grid, equations, numbers, operators, tier }
}

/** Every open cell (not blocked, not fixed) has a value. */
export function allFilled(grid) {
  return grid.every((row) => row.every((g) => g.kind === 'blocked' || g.fixed || g.value !== ''))
}

/** Indexes of equations that are not true with the values now in the grid (an empty cell counts as wrong). */
export function wrongEquations(grid, equations) {
  const out = []
  equations.forEach((eq, i) => {
    const [a, op, b, , res] = eq.cells.map(([r, c]) => grid[r][c].value)
    const ok = /^\d+$/.test(a) && /^\d+$/.test(b) && /^\d+$/.test(res) && evaluate(Number(a), op, Number(b)) === Number(res)
    if (!ok) out.push(i)
  })
  return out
}

export const isSolved = (grid, equations) => allFilled(grid) && wrongEquations(grid, equations).length === 0

/** Places `value` in open cell (r, c), taking it from the pool and returning any previous value. Pure. */
export function placeValue(state, r, c, value) {
  const g = state.grid[r]?.[c]
  if (!g || g.kind === 'blocked' || g.fixed) return state
  const poolKey = g.kind === 'operator' ? 'operators' : g.kind === 'number' ? 'numbers' : null
  if (!poolKey || !(state[poolKey][value] > 0)) return state
  const pool = { ...state[poolKey] }
  if (g.value) pool[g.value] = (pool[g.value] || 0) + 1
  pool[value] -= 1
  const grid = state.grid.map((row, ri) => (ri !== r ? row : row.map((cell, ci) => (ci === c ? { ...cell, value } : cell))))
  return { ...state, grid, [poolKey]: pool }
}

/** Empties open cell (r, c) and returns its value to the pool. Pure. */
export function clearValue(state, r, c) {
  const g = state.grid[r]?.[c]
  if (!g || g.fixed || !g.value) return state
  const poolKey = g.kind === 'operator' ? 'operators' : 'numbers'
  const pool = { ...state[poolKey], [g.value]: (state[poolKey][g.value] || 0) + 1 }
  const grid = state.grid.map((row, ri) => (ri !== r ? row : row.map((cell, ci) => (ci === c ? { ...cell, value: '' } : cell))))
  return { ...state, grid, [poolKey]: pool }
}

export const showOp = (v) => (v === '*' ? '\u00d7' : v === '/' ? '\u00f7' : v === '-' ? '\u2212' : v)
