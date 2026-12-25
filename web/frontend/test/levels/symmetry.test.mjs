// Symmetry: each level 1..5 draws a different board size (it used to draw the medium 5x5 at every level), and no wrong
// option can equal the right one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateSymmetry, mirrorGrid, SYMMETRY_LEVELS } from '../../src/components/puzzles/symmetryLogic.js'
import { seeded } from './seeded.mjs'

test('each level produces a different board size', () => {
  const sizes = [1, 2, 3, 4, 5].map((level) => {
    const q = JSON.parse(generateSymmetry(level, seeded(level)).question)
    assert.equal(q.half.length, q.size)
    assert.equal(q.half[0].length, Math.ceil(q.size / 2))
    for (const o of q.options) assert.deepEqual([o.grid.length, o.grid[0].length], [q.size, q.size])
    assert.equal(generateSymmetry(level).timer, SYMMETRY_LEVELS[level - 1].timer)
    return q.size
  })
  assert.deepEqual(sizes, [4, 5, 6, 7, 8])
  assert.equal(JSON.parse(generateSymmetry('Master', seeded(1)).question).size, 8)
})

test('option 0 is the mirror and every wrong option differs from it, at every level', () => {
  for (let level = 1; level <= 5; level++) {
    for (let seed = 1; seed <= 200; seed++) {
      const q = JSON.parse(generateSymmetry(level, seeded(seed * 31 + level)).question)
      const right = JSON.stringify(mirrorGrid(q.half, q.size))
      const opts = Object.fromEntries(q.options.map((o) => [o.id, JSON.stringify(o.grid)]))
      assert.equal(opts[0], right)
      for (const id of [1, 2, 3]) assert.notEqual(opts[id], right, `level ${level} seed ${seed} option ${id}`)
      const row = JSON.parse(right)
      for (const r of row) assert.deepEqual(r, [...r].reverse(), 'the right answer is symmetric')
    }
  }
})
