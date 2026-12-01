// The per-browser daily puzzle cache is keyed by type AND difficulty (it was keyed by type only, so one
// difficulty's puzzles were served for every difficulty until the next day).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readDailyCache, writeDailyCache, dailyCacheKey, DAILY_CACHE_KEY } from '../../src/utils/dailyCache.js'

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m } }
const T = '2026-12-01'

test('easy and medium puzzles of the same game are cached separately', () => {
  const s = mem()
  writeDailyCache(T, { wordsnake: [{ puzzleId: 'e1' }] }, 'easy', s)
  assert.deepEqual(readDailyCache('wordsnake', 'easy', T, s), [{ puzzleId: 'e1' }])
  assert.equal(readDailyCache('wordsnake', 'medium', T, s), null, 'medium must not get the easy puzzles')
  writeDailyCache(T, { wordsnake: [{ puzzleId: 'm1' }], anagram: [{ puzzleId: 'a1' }] }, 'medium', s)
  assert.deepEqual(readDailyCache('wordsnake', 'easy', T, s), [{ puzzleId: 'e1' }], 'the easy entry survives')
  assert.deepEqual(readDailyCache('wordsnake', 'medium', T, s), [{ puzzleId: 'm1' }])
  assert.deepEqual(readDailyCache('anagram', 'medium', T, s), [{ puzzleId: 'a1' }])
  assert.equal(readDailyCache('anagram', 'easy', T, s), null)
})

test('a new day replaces the cache, and a stale day reads as empty', () => {
  const s = mem()
  writeDailyCache('2026-11-30', { wordsnake: [{ puzzleId: 'old' }] }, 'easy', s)
  assert.equal(readDailyCache('wordsnake', 'easy', T, s), null)
  writeDailyCache(T, { wordsnake: [{ puzzleId: 'new' }] }, 'easy', s)
  assert.deepEqual(Object.keys(JSON.parse(s._m.get(DAILY_CACHE_KEY)).puzzles), [dailyCacheKey('wordsnake', 'easy')])
})

test('an old-format entry (keyed by type only) is ignored rather than served for the wrong difficulty', () => {
  const s = mem()
  s._m.set(DAILY_CACHE_KEY, JSON.stringify({ date: T, puzzles: { wordsnake: [{ puzzleId: 'legacy' }] } }))
  assert.equal(readDailyCache('wordsnake', 'easy', T, s), null)
  writeDailyCache(T, { wordsnake: [{ puzzleId: 'e1' }] }, 'easy', s)
  assert.deepEqual(readDailyCache('wordsnake', 'easy', T, s), [{ puzzleId: 'e1' }])
})

test('corrupt, missing or throwing storage never throws', () => {
  const bad = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(readDailyCache('wordsnake', 'easy', T, bad), null)
  assert.doesNotThrow(() => writeDailyCache(T, { wordsnake: [] }, 'easy', bad))
  assert.equal(readDailyCache('wordsnake', 'easy', T, null), null)
  assert.doesNotThrow(() => writeDailyCache(T, { wordsnake: [] }, 'easy', null))
  const s = mem(); s._m.set(DAILY_CACHE_KEY, '{not json')
  assert.equal(readDailyCache('wordsnake', 'easy', T, s), null)
  assert.doesNotThrow(() => writeDailyCache(T, { wordsnake: [{ puzzleId: 'x' }] }, 'easy', s))
  assert.deepEqual(readDailyCache('wordsnake', 'easy', T, s), [{ puzzleId: 'x' }])
})

test('a damaged entry (not a list of puzzle objects) is ignored', () => {
  for (const bad of ['oops', 5, { a: 1 }, [1, 2], [null], ['x']]) {
    const s = mem(); s._m.set(DAILY_CACHE_KEY, JSON.stringify({ date: T, puzzles: { [dailyCacheKey('wordsnake', 'easy')]: bad } }))
    assert.equal(readDailyCache('wordsnake', 'easy', T, s), null, JSON.stringify(bad))
  }
})
