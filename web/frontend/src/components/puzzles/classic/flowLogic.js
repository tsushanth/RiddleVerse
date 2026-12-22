// --- web classic puzzles --- Flow Puzzle: pure game logic (no DOM). Port of android FlowPuzzleScreen.kt.
// The generator builds a Hamiltonian path over the whole grid and cuts it into segments, so the segments
// are a full-cover solution: every generated board is solvable by construction (tested in test/classic).
import { mulberry32, randInt } from './rng.js'

export const COLORS = [
  '#E53E3E', '#38A169', '#3182CE', '#D69E2E', '#805AD5', '#DD6B20',
  '#319795', '#EC4899', '#4A5568', '#2B6CB0', '#9F7AEA', '#84CC16',
]
export const LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']

/**
 * Grid size, pair count, time limit (s) and base score per web tier 0..4 (Easy..Master).
 * Android has 3 levels: easy 6x6/4 pairs/120 s, medium 8x8/6/180 s, hard 10x10/8/240 s; those are tiers 1..3,
 * with a smaller board below and a larger one above.
 */
export function configFor(tier) {
  switch (tier) {
    case 0: return { n: 5, pairs: 4, timeLimit: 90, base: 80, shape: 'easy' }
    case 1: return { n: 6, pairs: 4, timeLimit: 120, base: 100, shape: 'easy' }
    case 3: return { n: 10, pairs: 8, timeLimit: 240, base: 300, shape: 'hard' }
    case 4: return { n: 12, pairs: 10, timeLimit: 300, base: 400, shape: 'hard' }
    default: return { n: 8, pairs: 6, timeLimit: 180, base: 200, shape: 'medium' }
  }
}

/** Same shape rules as Android's HCfg: minimum segment length and bends per segment. */
function cutConfig(n, pairs, shape) {
  const pairCount = Math.min(pairs, Math.floor((n * n) / 4))
  if (shape === 'easy') return { pairCount, minSegLen: Math.max(4, Math.floor(n / 2)), minBends: 1 }
  if (shape === 'medium') return { pairCount, minSegLen: Math.max(5, n - 3), minBends: 2 }
  return { pairCount, minSegLen: Math.max(6, n - 2), minBends: 3 }
}

export const xy = (n, idx) => [idx % n, Math.floor(idx / n)]

export function neighbors(n, idx) {
  const [x, y] = xy(n, idx)
  const out = []
  if (x > 0) out.push(idx - 1)
  if (x < n - 1) out.push(idx + 1)
  if (y > 0) out.push(idx - n)
  if (y < n - 1) out.push(idx + n)
  return out
}

export const adjacent = (n, a, b) => {
  const [ax, ay] = xy(n, a)
  const [bx, by] = xy(n, b)
  return Math.abs(ax - bx) + Math.abs(ay - by) === 1
}

function dir(n, a, b) {
  const d = b - a
  return d === -1 ? 0 : d === 1 ? 1 : d === -n ? 2 : 3
}

export function bendsCount(n, seq) {
  if (seq.length < 3) return 0
  let bends = 0
  let prev = dir(n, seq[0], seq[1])
  for (let i = 1; i < seq.length - 1; i++) {
    const d = dir(n, seq[i], seq[i + 1])
    if (d !== prev) { bends++; prev = d }
  }
  return bends
}

/**
 * Random Hamiltonian path by the backbite walk: start from the zig-zag and apply many random backbite moves.
 * Android grows one with a randomized DFS; that DFS can take seconds on 10x10+ boards in a browser, while
 * backbite is always valid and takes about a millisecond. The result is the same kind of path (covers every
 * cell, bendy), and it is cut into segments by the same rules below.
 */
export function randomHamiltonian(n, rng) {
  const path = snakePath(n)
  const len = path.length
  const pos = new Int32Array(len)
  path.forEach((c, i) => { pos[c] = i })
  const reverse = (i, j) => {
    while (i < j) {
      const t = path[i]; path[i] = path[j]; path[j] = t
      pos[path[i]] = i; pos[path[j]] = j
      i++; j--
    }
  }
  const moves = 12 * len
  for (let m = 0; m < moves; m++) {
    if (rng() < 0.5) {
      const end = path[len - 1]
      const nb = neighbors(n, end).filter((q) => q !== path[len - 2])
      if (!nb.length) continue
      const q = nb[randInt(rng, nb.length)]
      reverse(pos[q] + 1, len - 1)
    } else {
      const head = path[0]
      const nb = neighbors(n, head).filter((q) => q !== path[1])
      if (!nb.length) continue
      const q = nb[randInt(rng, nb.length)]
      reverse(0, pos[q] - 1)
    }
  }
  return path
}

/** Row-wise zig-zag: always a Hamiltonian path. */
export function snakePath(n) {
  const out = []
  for (let y = 0; y < n; y++) {
    if (y % 2 === 0) for (let x = 0; x < n; x++) out.push(y * n + x)
    else for (let x = n - 1; x >= 0; x--) out.push(y * n + x)
  }
  return out
}

function cutPreferBends(n, path, cfg, rng) {
  const len = path.length
  const k = cfg.pairCount
  if (k <= 1) return [path]
  const bends = []
  for (let i = 1; i < len - 1; i++) if (dir(n, path[i - 1], path[i]) !== dir(n, path[i], path[i + 1])) bends.push(i)
  if (!bends.length) return null
  const cuts = new Array(k + 1).fill(0)
  cuts[k] = len
  let last = 0
  let placed = 1
  for (const b of bends) {
    if (b - last >= cfg.minSegLen && len - b >= cfg.minSegLen && placed < k) { cuts[placed++] = b; last = b }
    if (placed === k) break
  }
  if (placed < k) return null
  const segsOf = () => Array.from({ length: k }, (_, i) => path.slice(cuts[i], cuts[i + 1]))
  const good = (segs) => segs.every((s) => s.length >= cfg.minSegLen && bendsCount(n, s) >= cfg.minBends)
  let segs = segsOf()
  if (good(segs)) return segs
  for (let t = 0; t < 40; t++) {
    const idx = 1 + randInt(rng, k - 1)
    const delta = rng() < 0.5 ? 1 : -1
    const lo = cuts[idx - 1] + cfg.minSegLen
    const hi = cuts[idx + 1] - cfg.minSegLen
    const pos = Math.min(hi, Math.max(lo, cuts[idx] + delta))
    if (pos !== cuts[idx]) {
      cuts[idx] = pos
      segs = segsOf()
      if (good(segs)) return segs
    }
  }
  return null
}

export function equalCut(path, k) {
  const out = []
  let start = 0
  for (let i = 0; i < k; i++) {
    const end = i === k - 1 ? path.length : Math.floor(((i + 1) * path.length) / k)
    out.push(path.slice(start, end))
    start = end
  }
  return out
}

/** Builds { n, pairs: [{ id, color, label, start, end }], solution: number[][] } (solution[i] is pair i's path). */
export function generate(n, pairs, shape, rng) {
  const cfg = cutConfig(n, pairs, shape)
  let segments = null
  // Retry Hamiltonian paths before the equal-cut fallback, so boards keep the bendy Android shape.
  let path = null
  for (let attempt = 0; attempt < 30 && !segments; attempt++) {
    path = randomHamiltonian(n, rng)
    segments = cutPreferBends(n, path, cfg, rng)
  }
  if (!segments) segments = equalCut(path, cfg.pairCount)
  const k = Math.min(segments.length, cfg.pairCount)
  const out = []
  const solution = []
  for (let i = 0; i < k; i++) {
    const seg = segments[i]
    out.push({ id: `pair_${i}`, color: COLORS[i % COLORS.length], label: LABELS[i % LABELS.length], start: seg[0], end: seg[seg.length - 1] })
    solution.push(seg)
  }
  return { n, pairs: out, solution }
}

export function newGame(tier, seed) {
  const c = configFor(tier)
  const { n, pairs, solution } = generate(c.n, c.pairs, c.shape, mulberry32(seed))
  return { tier, n, pairs, solution, paths: pairs.map(() => []), moves: 0, shown: false, timeLimit: c.timeLimit, base: c.base }
}

/** Pair index whose endpoint is at idx, or -1. */
export function endpointAt(g, idx) {
  return g.pairs.findIndex((p) => p.start === idx || p.end === idx)
}

/** Which pair's line (or endpoint) occupies idx, or -1. */
export function ownerAt(g, idx) {
  const e = endpointAt(g, idx)
  if (e >= 0) return e
  return g.paths.findIndex((path) => path.includes(idx))
}

export function isPathComplete(g, p) {
  const path = g.paths[p]
  const { start, end } = g.pairs[p]
  return path.length >= 2 && ((path[0] === start && path[path.length - 1] === end) || (path[0] === end && path[path.length - 1] === start))
}

export const completedCount = (g) => g.pairs.reduce((c, _, p) => c + (isPathComplete(g, p) ? 1 : 0), 0)
export const isSolved = (g) => g.pairs.length > 0 && completedCount(g) === g.pairs.length

/** Cells covered by a line or an endpoint. */
export function filledCount(g) {
  const s = new Set()
  g.pairs.forEach((p) => { s.add(p.start); s.add(p.end) })
  g.paths.forEach((path) => path.forEach((i) => s.add(i)))
  return s.size
}

function setPath(g, p, path) {
  const paths = g.paths.slice()
  paths[p] = path
  return { ...g, paths }
}

/** Starts (or restarts) pair p's line at one of its endpoints. Counts a move, like a drag start on Android. */
export function startPath(g, p, from) {
  const { start, end } = g.pairs[p]
  if (from !== start && from !== end) return g
  return { ...setPath(g, p, [from]), moves: g.moves + 1 }
}

/**
 * Extends pair p's line to idx. Returns { game, result } with result one of
 * 'ok', 'back' (stepped back one cell), 'same', 'done' (line already complete), 'not_adjacent', 'endpoint'
 * (another pair's dot) or 'blocked' (another line).
 */
export function extendPath(g, p, idx) {
  const path = g.paths[p]
  if (!path.length) return { game: g, result: 'not_adjacent' }
  const tail = path[path.length - 1]
  if (idx === tail) return { game: g, result: 'same' }
  if (path.length >= 2 && path[path.length - 2] === idx) return { game: setPath(g, p, path.slice(0, -1)), result: 'back' }
  if (isPathComplete(g, p)) return { game: g, result: 'done' }
  if (!adjacent(g.n, tail, idx)) return { game: g, result: 'not_adjacent' }
  const e = endpointAt(g, idx)
  if (e >= 0 && e !== p) return { game: g, result: 'endpoint' }
  if (e === p && idx === path[0]) return { game: g, result: 'blocked' }
  const at = path.indexOf(idx)
  if (at >= 0) return { game: setPath(g, p, path.slice(0, at + 1)), result: 'back' }
  if (g.paths.some((other, q) => q !== p && other.includes(idx))) return { game: g, result: 'blocked' }
  return { game: setPath(g, p, [...path, idx]), result: 'ok' }
}

export function clearAll(g) {
  return { ...g, paths: g.pairs.map(() => []), moves: 0 }
}

/** Fills in the generated full-cover solution (Give up / time out). */
export function withSolution(g) {
  return { ...g, paths: g.solution.map((s) => s.slice()), shown: true }
}

/** Android calculateScore: base + 2 x seconds left - moves, never below 0. */
export function scoreFor(g, timeLeft) {
  return Math.max(0, g.base + 2 * Math.max(0, timeLeft) - g.moves)
}
