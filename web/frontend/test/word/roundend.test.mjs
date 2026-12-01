import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  IDLE_NUDGE_MS, summarizeRound, createRoundEnd, doneAction, shouldNudge, helperText,
} from '../../src/components/puzzles/roundEnd.js'

// Build a round the way WordPrefixPuzzle does: onAnswer calls are recorded, found words are read at the moment of ending.
function round(found) {
  const calls = []
  const words = [...found]
  const r = createRoundEnd((isCorrect, answer) => calls.push([isCorrect, answer]), () => words)
  return { r, calls, words }
}

test('Done ends the round once and reports the found words', () => {
  const { r, calls } = round(['pre', 'prefix'])
  assert.equal(r.end('done'), true)
  assert.deepEqual(calls, [[true, 'pre, prefix']])
  assert.equal(r.isEnded(), true)
  assert.equal(r.endedBy(), 'done')
})

test('Done and timer expiry report the same thing for the same state', () => {
  for (const found of [[], ['pre'], ['pre', 'prefix', 'preset']]) {
    const viaDone = round(found)
    const viaTimer = round(found)
    viaDone.r.end('done')
    viaTimer.r.end('timer')
    assert.deepEqual(viaDone.calls, viaTimer.calls)
    assert.deepEqual(viaDone.calls, [[found.length > 0, found.join(', ')]])
  }
})

test('timer and Done at the same moment fire onAnswer once (either order)', () => {
  const a = round(['pre'])
  assert.equal(a.r.end('timer'), true)
  assert.equal(a.r.end('done'), false)
  assert.equal(a.calls.length, 1)
  assert.equal(a.r.endedBy(), 'timer')

  const b = round(['pre'])
  assert.equal(b.r.end('done'), true)
  assert.equal(b.r.end('timer'), false)
  assert.equal(b.calls.length, 1)
  assert.equal(b.r.endedBy(), 'done')
})

test('repeat taps and repeated timer callbacks (StrictMode double updater) do not double fire', () => {
  const { r, calls } = round(['pre'])
  for (let i = 0; i < 5; i++) r.end('done')
  for (let i = 0; i < 5; i++) r.end('timer')
  assert.equal(calls.length, 1)
})

test('the result is read when the round ends, so a word found just before Done counts', () => {
  const { r, calls, words } = round([])
  words.push('late')
  r.end('done')
  assert.deepEqual(calls, [[true, 'late']])
})

test('reset (new puzzle) allows the next round to end again', () => {
  const { r, calls, words } = round(['pre'])
  r.end('done')
  r.reset()
  assert.equal(r.isEnded(), false)
  words.length = 0
  assert.equal(r.end('timer'), true)
  assert.deepEqual(calls, [[true, 'pre'], [false, '']])
})

test('zero words: Done asks first, one or more words: Done ends straight away', () => {
  assert.equal(doneAction({ ended: false, foundCount: 0 }), 'confirm')
  assert.equal(doneAction({ ended: false, foundCount: 1 }), 'end')
  assert.equal(doneAction({ ended: false, foundCount: 12 }), 'end')
})

test('Done does nothing after the round has ended', () => {
  assert.equal(doneAction({ ended: true, foundCount: 0 }), 'ignore')
  assert.equal(doneAction({ ended: true, foundCount: 3 }), 'ignore')
  assert.equal(shouldNudge({ ended: true, foundCount: 3, totalWords: 3, idleMs: IDLE_NUDGE_MS }), false)
})

test('zero-word path: confirm, keep playing, then a later Done ends normally', () => {
  const { r, calls, words } = round([])
  assert.equal(doneAction({ ended: r.isEnded(), foundCount: words.length }), 'confirm')
  assert.equal(calls.length, 0) // keep playing: nothing reported, round still open
  words.push('pre')
  assert.equal(doneAction({ ended: r.isEnded(), foundCount: words.length }), 'end')
  r.end('done')
  assert.deepEqual(calls, [[true, 'pre']])
})

test('zero-word path: End anyway reports an unsuccessful round, same as the clock running out empty', () => {
  const viaDone = round([])
  const viaTimer = round([])
  viaDone.r.end('done')
  viaTimer.r.end('timer')
  assert.deepEqual(viaDone.calls, [[false, '']])
  assert.deepEqual(viaDone.calls, viaTimer.calls)
})

test('summarizeRound is the single scoring rule: success means at least one word', () => {
  assert.deepEqual(summarizeRound([]), { isCorrect: false, answer: '' })
  assert.deepEqual(summarizeRound(['a']), { isCorrect: true, answer: 'a' })
})

test('nudge: needs a found word, then idle time or every word found; never with zero words', () => {
  const base = { ended: false, totalWords: 10 }
  assert.equal(shouldNudge({ ...base, foundCount: 0, idleMs: 999999 }), false)
  assert.equal(shouldNudge({ ...base, foundCount: 2, idleMs: IDLE_NUDGE_MS - 1 }), false)
  assert.equal(shouldNudge({ ...base, foundCount: 2, idleMs: IDLE_NUDGE_MS }), true)
  assert.equal(shouldNudge({ ...base, foundCount: 10, idleMs: 0 }), true)
  assert.equal(shouldNudge({ ended: false, totalWords: 0, foundCount: 2, idleMs: 0 }), false)
})

test('helper text: first time prompts, nudge and all-found say what to press, quiet afterwards', () => {
  assert.equal(helperText({ nudge: false, allFound: false, seenBefore: false }), 'Finished? Press Done to see your score.')
  assert.equal(helperText({ nudge: false, allFound: false, seenBefore: true }), '')
  assert.match(helperText({ nudge: true, allFound: false, seenBefore: true }), /Press Done/)
  assert.match(helperText({ nudge: true, allFound: true, seenBefore: true }), /every word/)
})

test('opt-in: only Word Prefix imports DoneButton and roundEnd', () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), '../../src')
  const hits = []
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(jsx?|mjs)$/.test(n) && /from\s+['"][^'"]*\/(DoneButton|roundEnd)(\.jsx?)?['"]/.test(readFileSync(p, 'utf8'))) hits.push(n)
    }
  }
  walk(src)
  assert.deepEqual(hits.sort(), ['WordPrefixPuzzle.jsx'])
})
