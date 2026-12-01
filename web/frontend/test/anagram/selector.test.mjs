// No-repeat selection for Anagram: shuffle bag within a session, recent history across sessions, a fixed daily word.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRng } from '../../src/components/puzzles/word/lib/prng.js'
import {
  createAnagramSelector, readHistory, writeHistory, recentWindow, HISTORY_KEY, utcDay,
} from '../../src/components/puzzles/anagram/anagramSelector.js'

const realBank = JSON.parse(fs.readFileSync(new URL('../../src/components/puzzles/anagram/anagramBank.json', import.meta.url)))
const fakeBank = (n, prefix = 'w') => {
  const list = []
  for (let i = 0; i < n; i++) {
    const s = String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + (Math.floor(i / 26) % 26)) + String.fromCharCode(97 + (Math.floor(i / 676) % 26))
    list.push([`${prefix}${s}x`.slice(0, 6) + 'ab', `clue ${i}`])
  }
  return { easy: list, medium: list.slice(), hard: list.slice() }
}
const memStorage = () => {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => m.delete(k), _m: m }
}
const day = (s) => () => new Date(`${s}T12:00:00Z`)
const words = (sel, level, n) => Array.from({ length: n }, () => sel.next(level).answer)

test('fake bank words are unique (so the tests below mean something)', () => {
  const b = fakeBank(200)
  assert.equal(new Set(b.easy.map(([w]) => w)).size, 200)
})

test('within one session there is no repeat until the whole level has been shown (real bank, every level)', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const size = realBank[level].length
    const sel = createAnagramSelector({ bank: realBank, storage: memStorage(), rng: createRng(7 + size).next, now: day('2026-12-01') })
    const seen = words(sel, level, size)
    assert.equal(new Set(seen).size, size, `${level}: repeat inside the first ${size} presses`)
  }
})

test('the 40 presses of a session never repeat, for 50 sessions with remembered history', () => {
  const storage = memStorage()
  for (let s = 0; s < 50; s++) {
    for (const level of ['easy', 'medium', 'hard']) {
      const sel = createAnagramSelector({ bank: realBank, storage, rng: createRng(1000 * s + level.length).next, now: day('2026-12-01') })
      const seen = words(sel, level, 40)
      assert.equal(new Set(seen).size, 40, `${level} session ${s}`)
    }
  }
})

test('across sessions the last N words are not served again', () => {
  const bank = fakeBank(300)
  const storage = memStorage()
  const N = recentWindow(300)
  assert.equal(N, 120)
  const first = createAnagramSelector({ bank, storage, rng: createRng(1).next, now: day('2026-12-01') })
  const a = words(first, 'easy', 60)
  const second = createAnagramSelector({ bank, storage, rng: createRng(2).next, now: day('2026-12-01') })
  const b = words(second, 'easy', 100)
  const aSet = new Set(a)
  assert.equal(b.filter((w) => aSet.has(w)).length, 0, 'second session replayed a word from the first')
  assert.equal(new Set(b).size, 100)
  const third = createAnagramSelector({ bank, storage, rng: createRng(3).next, now: day('2026-12-01') })
  const recent = new Set([...a, ...b].slice(-N))
  const c = words(third, 'easy', 20)
  assert.equal(c.filter((w) => recent.has(w)).length, 0)
})

test('when the pool is exhausted the oldest words come back first, never the newest', () => {
  const bank = fakeBank(40)
  const storage = memStorage()
  const sel = createAnagramSelector({ bank, storage, rng: createRng(5).next, now: day('2026-12-01') })
  const round1 = words(sel, 'easy', 39) // 40 words minus today's daily, which is served first, so 40 in total with it
  const all = new Set(round1)
  assert.ok(all.size >= 38)
  const next20 = words(sel, 'easy', 20)
  // the second round starts from the longest-ago words: none of the 20 most recent draws repeats immediately
  const last = new Set(round1.slice(-10))
  assert.equal(next20.slice(0, 10).filter((w) => last.has(w)).length, 0)
})

test('empty, missing, corrupt or throwing storage still works', () => {
  const bad = [
    null, undefined,
    { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } },
    { getItem: () => '{not json', setItem: () => {} },
    { getItem: () => '[1,2,3]', setItem: () => {} },
    { getItem: () => '{"recent":"nope","daily":5}', setItem: () => {} },
    { getItem: () => JSON.stringify({ recent: { easy: [1, null, {}, 'ok', 'NOT LOWER', 'a'.repeat(40)] }, daily: { easy: 'yesterday' } }), setItem: () => {} },
    { getItem: () => '', setItem: () => { throw new Error('quota') } },
  ]
  for (const storage of bad) {
    const sel = createAnagramSelector({ bank: realBank, storage, rng: createRng(9).next, now: day('2026-12-01') })
    const seen = words(sel, 'medium', 30)
    assert.equal(new Set(seen).size, 30)
  }
  assert.deepEqual(readHistory(null).recent.easy, [])
  assert.deepEqual(readHistory({ getItem: () => 'x' }).daily, {})
  writeHistory(null, readHistory(null)) // must not throw
})

test('history is persisted compactly and only as words', () => {
  const storage = memStorage()
  const sel = createAnagramSelector({ bank: realBank, storage, rng: createRng(4).next, now: day('2026-12-01') })
  words(sel, 'hard', 10)
  const raw = storage.getItem(HISTORY_KEY)
  assert.ok(raw.length < 4000)
  const parsed = JSON.parse(raw)
  assert.equal(parsed.recent.hard.length, 10)
  assert.ok(parsed.recent.hard.every((w) => /^[a-z]+$/.test(w)))
  assert.equal(parsed.daily.hard, '2026-12-01')
})

test('the daily word is the same for everyone on a date, differs between dates, is served first once and never at random', () => {
  const a = createAnagramSelector({ bank: realBank, storage: memStorage(), rng: createRng(1).next, now: day('2026-12-01') })
  const b = createAnagramSelector({ bank: realBank, storage: memStorage(), rng: createRng(99).next, now: day('2026-12-01') })
  for (const level of ['easy', 'medium', 'hard']) {
    assert.equal(a.dailyWord(level).w, b.dailyWord(level).w)
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']
    const ws = dates.map((d) => a.dailyWord(level, d).w)
    assert.ok(new Set(ws).size >= 5, `${level}: daily words barely change: ${ws}`)
  }
  const sel = createAnagramSelector({ bank: realBank, storage: memStorage(), rng: createRng(3).next, now: day('2026-12-01') })
  const first = sel.next('easy')
  assert.equal(first.daily, true)
  assert.equal(first.answer, sel.dailyWord('easy').w.toUpperCase())
  const rest = Array.from({ length: realBank.easy.length - 1 }, () => sel.next('easy'))
  assert.ok(rest.every((p) => !p.daily && p.answer !== first.answer), 'daily word served again at random')
})

test('the daily word is served once per day and level, and a new day brings a new one', () => {
  const storage = memStorage()
  const mk = (d) => createAnagramSelector({ bank: realBank, storage, rng: createRng(5).next, now: day(d) })
  assert.equal(mk('2026-12-01').next('medium').daily, true)
  assert.equal(mk('2026-12-01').next('medium').daily, false) // second page load the same day
  assert.equal(mk('2026-12-01').next('hard').daily, true) // another level has its own daily
  const nextDay = mk('2026-12-02').next('medium')
  assert.equal(nextDay.daily, true)
  assert.notEqual(nextDay.answer, mk('2026-12-01').dailyWord('medium').w.toUpperCase())
})

test('a daily word the player saw recently is skipped rather than repeated', () => {
  const storage = memStorage()
  const probe = createAnagramSelector({ bank: realBank, storage: memStorage(), now: day('2026-12-01') })
  const dw = probe.dailyWord('easy').w
  storage.setItem(HISTORY_KEY, JSON.stringify({ v: 1, recent: { easy: [dw] }, daily: {} }))
  const sel = createAnagramSelector({ bank: realBank, storage, rng: createRng(2).next, now: day('2026-12-01') })
  const p = sel.next('easy')
  assert.equal(p.daily, false)
  assert.notEqual(p.answer, dw.toUpperCase())
})

test('puzzles are well formed: scramble differs, same letters, id changes, answer upper case', () => {
  const sel = createAnagramSelector({ bank: realBank, storage: memStorage(), rng: createRng(8).next, now: day('2026-12-01') })
  const ids = new Set()
  for (const level of ['easy', 'medium', 'hard']) {
    for (let i = 0; i < 60; i++) {
      const p = sel.next(level)
      assert.equal(p.puzzleType, 'anagram')
      assert.equal(p.difficulty, level)
      assert.notEqual(p.question, p.answer)
      assert.equal(p.question.split('').sort().join(''), p.answer.split('').sort().join(''))
      assert.equal(p.answer, p.answer.toUpperCase())
      assert.ok(!ids.has(p.puzzleId))
      ids.add(p.puzzleId)
    }
  }
})

test('unknown level maps to medium; empty level returns null', () => {
  const sel = createAnagramSelector({ bank: realBank, storage: memStorage(), rng: createRng(1).next, now: day('2026-12-01') })
  assert.equal(sel.next('bogus').difficulty, 'medium')
  const empty = createAnagramSelector({ bank: { easy: [], medium: [], hard: [] }, storage: null })
  assert.equal(empty.next('easy'), null)
  assert.equal(utcDay(new Date('2026-12-01T23:59:59Z')), '2026-12-01')
})

test('a tiny pool still never crashes and cycles', () => {
  const bank = { easy: [['planet', 'a world that orbits a star'], ['garden', 'a place where flowers grow'], ['silver', 'a shiny grey metal']], medium: [], hard: [] }
  const sel = createAnagramSelector({ bank, storage: memStorage(), rng: createRng(2).next, now: day('2026-12-01') })
  const seen = words(sel, 'easy', 12)
  assert.equal(seen.length, 12)
  assert.ok(seen.every(Boolean))
})
