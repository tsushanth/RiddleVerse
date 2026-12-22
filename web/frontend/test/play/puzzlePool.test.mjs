// Pools for the games that used to cycle a small day set (puzzles/pool/poolSource.js): every distinct puzzle once before any
// repeats, a bag per type and difficulty, the pool size asked once per visit (0 too), the same type list as the backend, and
// the page asking the pool (chosen level, then easier ones) before the day set.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nextPoolPuzzle, POOL_TYPES, poolBagKey } from '../../src/components/puzzles/pool/poolSource.js'
import { nextPoolIndex, bagKey } from '../../src/components/puzzles/imagepuzzle/imagePuzzleBag.js'

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m } }
const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

test('every puzzle once before any repeats, per type and difficulty; pool size asked once, an empty level once', async () => {
  const calls = []
  const sizes = { 'trivia:easy': 7, 'math:easy': 3, 'crossword:hard': 0 }
  const fetchPool = async (t, d, i) => { calls.push([t, d, i]); const n = sizes[`${t}:${d}`] ?? 0; return i === undefined ? { success: true, count: n } : { success: true, count: n, puzzleData: { puzzleId: `${t}-${d}-${i}` } } }
  const s = store()
  const seen = []
  for (let k = 0; k < 14; k++) seen.push((await nextPoolPuzzle('trivia', 'easy', { storage: s, fetchPool })).puzzleId)
  assert.equal(new Set(seen.slice(0, 7)).size, 7, 'first 7: all different')
  assert.equal(new Set(seen.slice(7)).size, 7, 'second bag: all different')
  assert.notEqual(seen[7], seen[6], 'no puzzle twice in a row across bags')
  assert.equal(calls.filter(([t, , i]) => t === 'trivia' && i === undefined).length, 1)
  await nextPoolPuzzle('math', 'easy', { storage: s, fetchPool })
  assert.ok(s.getItem(poolBagKey('math', 'easy')) && s.getItem(poolBagKey('trivia', 'easy')), 'separate bags')
  assert.equal(await nextPoolPuzzle('crossword', 'hard', { storage: s, fetchPool }), null)
  assert.equal(await nextPoolPuzzle('crossword', 'hard', { storage: s, fetchPool }), null)
  assert.equal(calls.filter(([t]) => t === 'crossword').length, 1, 'an empty level is asked once per visit')
  await assert.rejects(nextPoolPuzzle('wordsnake', 'easy', { storage: s, fetchPool: async () => { throw new Error('HTTP 503') } }))
})

test('the image puzzle bag still works (shared bag code)', () => {
  const s = store()
  const got = Array.from({ length: 5 }, () => nextPoolIndex(s, 'easy', 5))
  assert.deepEqual([...got].sort(), [0, 1, 2, 3, 4])
  assert.ok(s.getItem(bagKey('easy')))
})

test('same type list as the backend; geography and the image puzzle are not in it', () => {
  const backend = src('../backend/services/puzzlePool.js')
  const list = [...backend.match(/POOL_TYPES = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()
  assert.deepEqual([...POOL_TYPES].sort(), list)
  const migration = src('../backend/supabase/migrations/20261222020000_puzzle_pool.sql')
  const kinds = [...migration.match(/p_type not in \(([\s\S]*?)\) then/)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()
  assert.deepEqual(kinds, list, 'the refresh function accepts the same types')
  assert.match(migration, /p_type = 'wordsearch'[\s\S]*puzzle_pool_size_level\(public\.puzzle_pool_wordsearch_size/, 'word search is pooled by board size')
  for (const t of ['geography_cities', 'geography_countries', 'imagepuzzle', 'anagram', 'memorypreviouspair']) assert.ok(!POOL_TYPES.has(t), t)
})

test('the page asks the pool (chosen level, then easier) before the day set', () => {
  const page = src('src/pages/PuzzlePage.jsx')
  const pool = page.indexOf('const own = await nextPoolPuzzle(type, d)')
  const day = page.indexOf('const found = await dailyPuzzleFor(type, d)')
  assert.ok(pool > 0 && day > pool)
  assert.match(page, /if \(POOL_TYPES\.has\(type\)\) \{\s+try \{\s+for \(const d of easierFallback\(diff\)\)/)
  assert.match(src('src/services/api.js'), /\/api\/puzzle-pool\/\$\{encodeURIComponent\(type\)\}/)
})
