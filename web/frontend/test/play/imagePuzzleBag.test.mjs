// Image puzzle shuffle bag (imagepuzzle/imagePuzzleBag.js) and source: every picture once before any repeat, no picture twice
// in a row across bags, a new bag when the pool size changes, and the pool asked for its size once per visit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { nextPoolIndex, bagKey } from '../../src/components/puzzles/imagepuzzle/imagePuzzleBag.js'

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m } }

test('every index once before any repeats, three bags in a row, never the same picture twice in a row', () => {
  const s = store()
  const n = 7
  const seen = []
  for (let i = 0; i < n * 3; i++) seen.push(nextPoolIndex(s, 'easy', n))
  for (let b = 0; b < 3; b++) assert.deepEqual([...seen.slice(b * n, b * n + n)].sort((x, y) => x - y), [0, 1, 2, 3, 4, 5, 6], `bag ${b + 1}`)
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1], `repeat at ${i}`)
})

test('difficulties keep separate bags; a different pool size starts a new bag; bad input', () => {
  const s = store()
  nextPoolIndex(s, 'easy', 5)
  nextPoolIndex(s, 'medium', 3)
  assert.equal(JSON.parse(s.getItem(bagKey('easy'))).cursor, 1)
  assert.equal(JSON.parse(s.getItem(bagKey('medium'))).count, 3)
  nextPoolIndex(s, 'easy', 6)
  const bag = JSON.parse(s.getItem(bagKey('easy')))
  assert.equal(bag.count, 6)
  assert.equal(bag.cursor, 1)
  assert.equal(nextPoolIndex(s, 'hard', 0), null)
  s.setItem(bagKey('hard'), '{not json')
  assert.ok(Number.isInteger(nextPoolIndex(s, 'hard', 4)), 'an unreadable bag is replaced')
  assert.equal(nextPoolIndex(s, 'one', 1), 0)
  assert.equal(nextPoolIndex(s, 'one', 1), 0, 'a pool of one can only repeat')
})

test('source: asks the pool size once, then the puzzle at the bag index; null when the pool is empty or fails', async () => {
  globalThis.window ??= { localStorage: store() }
  const { nextImagePuzzle } = await import('../../src/components/puzzles/imagepuzzle/imagePuzzleSource.js')
  const calls = []
  const fetchPool = async (d, i) => { calls.push([d, i]); return i === undefined ? { success: true, count: 3 } : { success: true, count: 3, puzzleData: { puzzleId: `${d}-${i}` } } }
  const s = store()
  const got = []
  for (let k = 0; k < 3; k++) got.push((await nextImagePuzzle('hard', { storage: s, fetchPool })).puzzleId)
  assert.deepEqual([...got].sort(), ['hard-0', 'hard-1', 'hard-2'])
  assert.equal(calls.filter(([, i]) => i === undefined).length, 1, 'pool size asked once')
  assert.equal(await nextImagePuzzle('none', { storage: s, fetchPool: async () => ({ success: true, count: 0 }) }), null)
  await assert.rejects(nextImagePuzzle('down', { storage: s, fetchPool: async () => { throw new Error('HTTP 503') } }))
})
