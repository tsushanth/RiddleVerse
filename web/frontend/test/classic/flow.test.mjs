import test from 'node:test'
import assert from 'node:assert/strict'
import * as F from '../../src/components/puzzles/classic/flowLogic.js'
import { mulberry32 } from '../../src/components/puzzles/classic/rng.js'

const SEEDS = 400

function checkFullCoverSolution(g) {
  const n = g.n
  const seen = new Set()
  assert.equal(g.solution.length, g.pairs.length)
  g.solution.forEach((seg, i) => {
    const { start, end } = g.pairs[i]
    assert.equal(seg[0], start)
    assert.equal(seg[seg.length - 1], end)
    assert.ok(seg.length >= 2, 'a pair has two distinct dots')
    for (let k = 0; k < seg.length; k++) {
      assert.ok(seg[k] >= 0 && seg[k] < n * n)
      assert.ok(!seen.has(seg[k]), 'paths never share a cell')
      seen.add(seg[k])
      if (k) assert.ok(F.adjacent(n, seg[k - 1], seg[k]), 'each step moves to a neighbouring cell')
    }
  })
  assert.equal(seen.size, n * n, 'the solution fills the whole board')
}

/**
 * Independent check: backtracking solver that only sees the dots (not the stored solution). It routes the pairs
 * one by one and prunes when any unrouted pair can no longer reach its partner through free cells.
 */
function solvableFromDotsOnly(n, pairs) {
  const owner = new Int16Array(n * n).fill(-1)
  pairs.forEach((p, i) => { owner[p.start] = i; owner[p.end] = i })
  let budget = 3e5
  const reachable = (from, to, i) => {
    const seen = new Uint8Array(n * n)
    const stack = [from]
    seen[from] = 1
    while (stack.length) {
      const c = stack.pop()
      for (const q of F.neighbors(n, c)) {
        if (q === to) return true
        if (seen[q] || owner[q] !== -1) continue
        seen[q] = 1
        stack.push(q)
      }
    }
    return false
  }
  const feasible = (i, cur) => {
    if (cur !== pairs[i].end && !reachable(cur, pairs[i].end, i)) return false
    for (let j = i + 1; j < pairs.length; j++) if (!reachable(pairs[j].start, pairs[j].end, j)) return false
    return true
  }
  const route = (i, cur) => {
    if (--budget < 0) throw new Error('budget')
    if (cur === pairs[i].end) return i + 1 === pairs.length || route(i + 1, pairs[i + 1].start)
    if (!feasible(i, cur)) return false
    const [ex, ey] = F.xy(n, pairs[i].end)
    const dist = (c) => { const [x, y] = F.xy(n, c); return Math.abs(x - ex) + Math.abs(y - ey) }
    for (const q of F.neighbors(n, cur).sort((a, b) => dist(a) - dist(b))) {
      if (q === pairs[i].end) { if (route(i, q)) return true; continue }
      if (owner[q] !== -1) continue
      owner[q] = i
      if (route(i, q)) return true
      owner[q] = -1
    }
    return false
  }
  return route(0, pairs[0].start)
}

test('tier configs: Android easy/medium/hard are tiers 1..3, grid grows with difficulty', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((t) => F.configFor(t).n), [5, 6, 8, 10, 12])
  assert.deepEqual([0, 1, 2, 3, 4].map((t) => F.configFor(t).pairs), [4, 4, 6, 8, 10])
  assert.deepEqual([1, 2, 3].map((t) => F.configFor(t).timeLimit), [120, 180, 240])
})

test(`every generated board is solvable: stored solution is a full-cover partition (5 tiers x ${SEEDS} seeds)`, () => {
  for (let tier = 0; tier < 5; tier++) {
    for (let s = 1; s <= SEEDS; s++) {
      const g = F.newGame(tier, s * 2654435761)
      assert.equal(g.n, F.configFor(tier).n)
      assert.equal(g.pairs.length, F.configFor(tier).pairs)
      const dots = new Set(g.pairs.flatMap((p) => [p.start, p.end]))
      assert.equal(dots.size, g.pairs.length * 2, 'no two dots share a cell')
      checkFullCoverSolution(g)
    }
  }
})

test('independent solver never finds a board unsolvable from the dots alone (tiers 0..2, 150 seeds each)', () => {
  for (let tier = 0; tier < 3; tier++) {
    let solved = 0
    for (let s = 1; s <= 150; s++) {
      const g = F.newGame(tier, s * 40503 + tier)
      // Shortest pairs first, as a person would; a search that runs out of budget is "not decided", never a pass.
      const order = g.pairs.slice().sort((a, b) => manhattan(g.n, a) - manhattan(g.n, b))
      let r
      try { r = solvableFromDotsOnly(g.n, order) } catch { r = null }
      assert.notEqual(r, false, `tier ${tier} seed ${s} has no solution`)
      if (r) solved++
    }
    assert.ok(solved >= 140, `tier ${tier}: solver connected ${solved}/150 boards`)
  }
})

function manhattan(n, p) {
  const [ax, ay] = F.xy(n, p.start)
  const [bx, by] = F.xy(n, p.end)
  return Math.abs(ax - bx) + Math.abs(ay - by)
}

test('playing the stored solution through extendPath solves the board (all tiers)', () => {
  for (let tier = 0; tier < 5; tier++) {
    for (let s = 1; s <= 50; s++) {
      let g = F.newGame(tier, s * 97 + tier)
      assert.equal(F.isSolved(g), false)
      g.solution.forEach((seg, p) => {
        // Alternate the direction a line is drawn in.
        const cells = s % 2 ? seg : seg.slice().reverse()
        g = F.startPath(g, p, cells[0])
        for (let k = 1; k < cells.length; k++) {
          const r = F.extendPath(g, p, cells[k])
          assert.equal(r.result, 'ok')
          g = r.game
        }
        assert.ok(F.isPathComplete(g, p))
      })
      assert.ok(F.isSolved(g))
      assert.equal(F.filledCount(g), g.n * g.n)
      assert.equal(g.moves, g.pairs.length)
    }
  }
})

test('shape rules from Android: bendy segments with a minimum length when the cut succeeds', () => {
  let bendy = 0
  let total = 0
  for (let s = 1; s <= 200; s++) {
    const g = F.newGame(3, s)
    total++
    if (g.solution.every((seg) => seg.length >= 8 && F.bendsCount(g.n, seg) >= 3)) bendy++
  }
  assert.ok(bendy / total > 0.9, `${bendy}/${total} boards used the bend-preferring cut`)
})

test('move rules: adjacency, other dots and lines block, stepping back retracts, complete lines stop', () => {
  const g0 = F.newGame(1, 12345)
  const [segA, segB] = g0.solution
  let g = F.startPath(g0, 0, segA[0])
  assert.equal(F.startPath(g0, 0, segA[1]).paths[0].length, segA.length === 2 ? 1 : 0, 'can only start on a dot')
  // not adjacent
  const far = [...Array(g.n * g.n).keys()].find((i) => !F.adjacent(g.n, segA[0], i) && i !== segA[0])
  assert.equal(F.extendPath(g, 0, far).result, 'not_adjacent')
  // draw two cells, step back one
  g = F.extendPath(g, 0, segA[1]).game
  if (segA.length > 2) {
    g = F.extendPath(g, 0, segA[2]).game
    const back = F.extendPath(g, 0, segA[1])
    assert.equal(back.result, 'back')
    assert.deepEqual(back.game.paths[0], [segA[0], segA[1]])
  }
  // another pair's line blocks
  let h = F.startPath(g0, 1, segB[0])
  for (let k = 1; k < segB.length; k++) h = F.extendPath(h, 1, segB[k]).game
  const tailA = h.paths[0]
  h = F.startPath(h, 0, segA[0])
  const nbOfB = F.neighbors(h.n, segA[0]).find((q) => segB.includes(q) && q !== segB[0] && q !== segB[segB.length - 1])
  if (nbOfB !== undefined) assert.equal(F.extendPath(h, 0, nbOfB).result, 'blocked')
  const dotB = F.neighbors(h.n, segA[0]).find((q) => q === segB[0] || q === segB[segB.length - 1])
  if (dotB !== undefined) assert.equal(F.extendPath(h, 0, dotB).result, 'endpoint')
  assert.ok(Array.isArray(tailA))
})

test('give up fills the real solution; clear resets; score follows Android (base + 2 x seconds - moves)', () => {
  const g = F.newGame(2, 7)
  const shown = F.withSolution(g)
  assert.ok(F.isSolved(shown))
  assert.ok(shown.shown)
  const cleared = F.clearAll(F.startPath(g, 0, g.pairs[0].start))
  assert.equal(cleared.moves, 0)
  assert.ok(cleared.paths.every((p) => p.length === 0))
  assert.equal(F.scoreFor({ ...g, moves: 10 }, 100), 200 + 200 - 10)
  assert.equal(F.scoreFor({ ...g, moves: 9999 }, 0), 0)
})

test('backbite path always covers every cell exactly once with neighbouring steps', () => {
  const rng = mulberry32(99)
  for (const n of [4, 5, 6, 8, 10, 12]) {
    for (let k = 0; k < 30; k++) {
      const p = F.randomHamiltonian(n, rng)
      assert.equal(new Set(p).size, n * n)
      for (let i = 1; i < p.length; i++) assert.ok(F.adjacent(n, p[i - 1], p[i]))
    }
  }
})

test('determinism: same tier and seed give the same board', () => {
  assert.deepEqual(F.newGame(4, 31337).pairs, F.newGame(4, 31337).pairs)
})
