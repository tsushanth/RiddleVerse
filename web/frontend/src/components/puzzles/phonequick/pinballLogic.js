// Pinball Physics (type key `pinballdeflector`), ported from android/.../AdaptivePinballDeflectorPuzzleScreen.kt.
// Rules: a square board shows deflectors ( / and \ ) for a few seconds, then hides them. A ball enters from a marked spot on
// the edge. Picture its path: each deflector turns it 90 degrees. Tap the edge spot where it leaves the board.
import { PHONE_LEVELS, levelOf } from './phoneLevels.js'

/** generateAdaptivePinballPuzzle, Beginner..Expert as Easy..Master; timeLimit comes from the shared phone table. */
export const PINBALL_LEVELS = {
  1: { size: 4, deflectors: 2, memoryMs: 8000 },
  2: { size: 5, deflectors: 3, memoryMs: 6000 },
  3: { size: 6, deflectors: 4, memoryMs: 5000 },
  4: { size: 7, deflectors: 5, memoryMs: 4000 },
  5: { size: 8, deflectors: 6, memoryMs: 3000 },
}
export const SLASH = 1 // '/'
export const BACKSLASH = 2 // '\'

export const pinballConfig = (level) => ({ ...PINBALL_LEVELS[levelOf(level)], timeLimit: PHONE_LEVELS[levelOf(level)].timeLimit })

const DIRS = { UP: [-1, 0], DOWN: [1, 0], LEFT: [0, -1], RIGHT: [0, 1] }
const TURN = {
  [SLASH]: { UP: 'RIGHT', RIGHT: 'UP', DOWN: 'LEFT', LEFT: 'DOWN' },
  [BACKSLASH]: { UP: 'LEFT', LEFT: 'UP', DOWN: 'RIGHT', RIGHT: 'DOWN' },
}

/**
 * The phone's simulation: on each cell, a deflector there turns the ball first, then it moves one cell. Returns the cells
 * visited and the exit (the first position off the board: row or col is -1 or size).
 */
export function simulate(p) {
  const at = new Map(p.deflectors.map((d) => [`${d.row},${d.col}`, d.type]))
  let { row, col } = p.start
  let dir = p.direction
  const path = [{ row, col }]
  for (let step = 0; step < 4 * p.size * p.size + 8; step++) {
    const t = at.get(`${row},${col}`)
    if (t) dir = TURN[t][dir]
    row += DIRS[dir][0]; col += DIRS[dir][1]
    path.push({ row, col })
    if (row < 0 || col < 0 || row >= p.size || col >= p.size) return { path, exit: { row, col } }
  }
  return { path, exit: null }
}

/** The edge spot a ball enters from, as an off-board position (where the start marker is drawn). */
export function entrySpot(p) {
  const [dr, dc] = DIRS[p.direction]
  return { row: p.start.row - dr, col: p.start.col - dc }
}

/** Every selectable edge spot (outside each row and column). */
export function edgeSpots(size) {
  const out = []
  for (let c = 0; c < size; c++) out.push({ row: -1, col: c }, { row: size, col: c })
  for (let r = 0; r < size; r++) out.push({ row: r, col: -1 }, { row: r, col: size })
  return out
}

const same = (a, b) => !!a && !!b && a.row === b.row && a.col === b.col

/**
 * The phone generator: random distinct cells with random deflectors, and a random start on a random edge. The phone does not
 * check the result; the start marker cannot be tapped there, so a ball that comes back out where it went in had no right
 * answer. Here such boards are drawn again (the only change), so every puzzle has an answer that can be tapped.
 */
export function generatePinball(level, rng = Math.random) {
  const cfg = pinballConfig(level)
  const n = cfg.size
  for (let attempt = 0; attempt < 200; attempt++) {
    const used = new Set()
    const deflectors = []
    while (deflectors.length < cfg.deflectors) {
      const row = Math.floor(rng() * n), col = Math.floor(rng() * n)
      if (used.has(`${row},${col}`)) continue
      used.add(`${row},${col}`)
      deflectors.push({ row, col, type: rng() < 0.5 ? SLASH : BACKSLASH })
    }
    const edge = Math.floor(rng() * 4)
    const k = Math.floor(rng() * n)
    const [start, direction] = [
      [{ row: 0, col: k }, 'DOWN'], [{ row: k, col: n - 1 }, 'LEFT'], [{ row: n - 1, col: k }, 'UP'], [{ row: k, col: 0 }, 'RIGHT'],
    ][edge]
    const p = { size: n, deflectors, start, direction, memoryMs: cfg.memoryMs }
    const { exit } = simulate(p)
    if (exit && !same(exit, entrySpot(p))) return p
  }
  throw new Error('could not generate a pinball board')
}

export const isRightExit = (p, spot) => same(simulate(p).exit, spot)

/** The phone's calculateAdaptivePinballScore. */
export function pinballScore({ correct, memoryMs, guessMs, attempt, size, deflectorCount, level, streak, memoryAllowedMs }) {
  if (!correct) return 0
  const lv = PHONE_LEVELS[levelOf(level)]
  const base = lv.basePoints
  const complexity = 1 + (size - 3) * 0.2 + (deflectorCount - 2) * 0.15
  const m = memoryMs / 1000, mExp = memoryAllowedMs / 1000
  const memoryBonus = m <= mExp * 0.5 ? base * 0.4 : m <= mExp * 0.7 ? base * 0.2 : m <= mExp * 0.9 ? base * 0.1 : 0
  const g = guessMs / 1000
  const speed = g <= 5 ? base * 0.3 : g <= 10 ? base * 0.2 : g <= 15 ? base * 0.1 : 0
  const physics = Math.floor(base * 0.3 * lv.complexity)
  const attemptBonus = attempt === 1 ? Math.floor(base * 0.25) : Math.max(0, Math.floor(base * 0.25 * (1 - (attempt - 1) * 0.15)))
  const final = Math.floor(base * complexity * (1 + streak * 0.1)) + physics + Math.floor(memoryBonus) + Math.floor(speed) + attemptBonus
  return Math.max(final, Math.floor(base / 4))
}
