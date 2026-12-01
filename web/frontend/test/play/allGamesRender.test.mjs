// Drift guard: every web puzzle type is rendered through PuzzleRenderer with the payload the backend really stores for it
// (fixtures in test/play/fixtures, built from the generators and the Android parsers) and with the page's empty fallback
// puzzle, and must show its board or the friendly fallback, never a blank card, a raw JSON prompt or a timer alone.
// Games whose stored rows do not fit the component are listed in KNOWN_GAPS with the reason: they must still render without
// throwing (so the boundary is never needed for data), and the list is the to-do for the next fix. Add a game to the
// registries and this test fails until it renders.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as FA from './fixtures/generatorPayloadsA.mjs'
import * as FB from './fixtures/generatorPayloadsB.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, R
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  R = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
})
after(async () => { await server?.close() })

const strip = (h) => h.replace(/<!-- -->/g, '')
const render = (type, puzzle) => strip(renderToStaticMarkup(React.createElement(R.default, { puzzleType: type, puzzle, onAnswer() {} })))
const interactive = (html) => (html.match(/<(button|input|select|textarea)\b|data-row=|role="button"|<canvas|role="group"/g) || []).length
const fallbackPage = (type) => ({ puzzleId: `local-${type}-1`, puzzleType: type, question: '', answer: '', hint: '', options: [], timer: '1:30', difficulty: 1 })

// Rows exactly as the backend stores them for the types that have a generator.
const payloads = { ...FA.payloads, ...FB.payloads }
const GRID = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, c) => 'XZQJKV'[(r * 3 + c) % 6]))
const WORDS = ['CAT', 'DOG', 'BIRD']
WORDS.forEach((w, i) => [...w].forEach((ch, c) => { GRID[i][c] = ch }))
payloads.wordsearch = { puzzleId: 'ws-1', puzzleType: 'wordsearch', question: JSON.stringify({ matrix: GRID, words: WORDS.map((w) => ({ word: w, hint: `hint ${w}`, direction: 'horizontal', length: w.length })), width: 6, height: 6 }), answer: '[]', hint: '', difficulty: 'easy', options: [] }
payloads.cryptoword = { puzzleId: 'cw-1', puzzleType: 'crypto', question: 'Be the change you wish to see in the world.', answer: 'Mahatma Gandhi', hint: 'Quote by "Mahatma Gandhi"', difficulty: 'easy', options: [] }
payloads.colortextmatching = { ...FB.payloads.colortextmatching } // Android's config row, the only shape that exists

// Stored shapes the component cannot play yet (see fixtures notes for each). They must not throw and must show something.
const KNOWN_GAPS = {
  conversion: 'stored as {value1,unit1,value2,unit2,comparison} with answer "placeholder"; component wants value/from/to',
  percentage: 'rows are type "percentages" (never served); wrapper question shown raw',
  average: 'wrapper question shown raw, answer in the wrapper',
  division: 'several problems against a single-problem UI',
  subtraction: 'several problems against a single-problem UI',
  discountprice: 'different game (rank by final price) from the component',
  tipbubble: 'tipPercentage vs tipPercent, no total',
  subscription: 'different game from the component',
  mathestimation: 'numbers array + sum, no options',
  mathcomparison: 'stored as a pair sequence; component reads left/right',
  numbersum: 'Android stub is plain text',
  numbersequence: 'no backend generator; Android builds a tap game',
  mathexpression: 'no backend generator; Android generates on device',
  memorypreviouspair: 'sequence/linkingNumbers not read',
  memorysequencing: 'order only in items[].correctOrder, answer empty',
  triangledotmemory: 'Android config only',
  symmetry: 'Android draw game vs web pick-the-mirror',
  dualcard: 'Android stub, different game',
  colorshapematching: 'Android uses another key; local web game only',
  progressivereveal: 'stored type progressiverevelation is not mapped; hint carries the answer',
  qa: 'reached via storypuzzle/riddle rows',
  memorystory: 'answer is empty, correct items only in the wrapper',
}
// Lazy-loaded game families cannot render on the server; the headless-browser sweep covers them (see PR description).
const LAZY = new Set(['trail', 'pixellogic', 'tubetint', 'piecepack', 'crateshift', 'conduit', 'crowns', 'tilemerge', 'slidetiles', 'lightflip', 'safesweep', 'disctower', 'linkup', 'riddles'])

test('every registered game has a renderer and is covered here or in the lazy list', () => {
  const canon = [...new Set(Object.values(R.typeMap))].filter((c) => R.renderers[c])
  assert.ok(canon.length >= 60, `expected the full registry, got ${canon.length}`)
  for (const c of LAZY) assert.equal(typeof R.renderers[c], 'function', c)
  for (const c of Object.keys(KNOWN_GAPS)) assert.ok(R.renderers[c], `${c} in KNOWN_GAPS but not registered`)
})

const textOf = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
const rawJson = (text) => /\{"|\[\{|"question"/.test(text)
// Server render runs no effects, so games that build their board in an effect show only their frame here; the headless-browser
// sweep (PR description) checks those. What can be checked here: no throw, not just a timer, no raw JSON shown as the prompt.

test('the empty fallback puzzle the page serves when the API has none renders, never throws, never shows raw JSON', () => {
  const failures = []
  for (const c of new Set(Object.values(R.typeMap))) {
    if (!R.renderers[c] || LAZY.has(c)) continue
    let html
    try { html = render(c, fallbackPage(c)) } catch (e) { failures.push(`${c}: threw ${e.message.slice(0, 80)}`); continue }
    const text = textOf(html)
    if (text.length < 8) failures.push(`${c}: blank card`)
    if (rawJson(text)) failures.push(`${c}: raw JSON on screen: ${text.slice(0, 60)}`)
  }
  assert.deepEqual(failures, [])
})

test('stored generator payloads: no throw, and every game whose rows fit shows real content, not a timer or raw JSON', () => {
  const failures = []
  const gaps = []
  for (const [type, puzzle] of Object.entries(payloads)) {
    const canon = R.typeMap[puzzle.puzzleType] || R.typeMap[type] || type
    if (!R.renderers[canon] || LAZY.has(canon)) continue
    let html
    try { html = render(puzzle.puzzleType, puzzle) } catch (e) { failures.push(`${type}: threw ${e.message.slice(0, 80)}`); continue }
    const text = textOf(html).replace(/^\d+:\d\d\s*/, '')
    const good = text.length >= 20 && !rawJson(text) && !/Reload/.test(html)
    if (KNOWN_GAPS[type]) { gaps.push(`${type} (${good ? 'renders, not verified playable' : 'degenerate'}): ${KNOWN_GAPS[type]}`); continue }
    if (!good) failures.push(`${type}: nothing but a frame for its stored payload: "${text.slice(0, 60)}"`)
  }
  assert.deepEqual(failures, [])
  console.log(`known gaps, ${gaps.length}:\n  ${gaps.join('\n  ')}`)
})

test('games that only play server data show the friendly fallback when the page found no puzzle (no empty frame, no "null")', () => {
  assert.equal(R.isEmptyPuzzle(fallbackPage('trivia')), true)
  assert.equal(R.isEmptyPuzzle(payloads.trivia), false)
  for (const c of ['trivia', 'qa', 'anagram', 'antonymballoon', 'synonymgrouping', 'letterset', 'wordsnake', 'sentencetransitions', 'uniqueobject']) {
    const html = render(c, fallbackPage(c))
    assert.match(html, />Reload</, c)
    assert.match(html, />Back to puzzles</, c)
  }
  // a real puzzle is never mistaken for an empty one
  assert.doesNotMatch(render('trivia', payloads.trivia), /Reload/)
})

test('Colour Match builds its rounds when the puzzle is the Android config or empty, and plays them', async () => {
  const D = await server.ssrLoadModule('/src/components/puzzles/colorTextData.js')
  for (const q of [payloads.colortextmatching.question, '', '{}', null]) {
    const r = D.normalizeColorText({ puzzleId: 'c1', question: q, answer: q === '' ? '' : 'generated', difficulty: 'easy', options: [] })
    assert.equal(r.mode, 'multi')
    assert.ok(r.items.length >= 5)
    assert.equal(r.items.length, r.answers.length)
    for (const [i, it] of r.items.entries()) {
      assert.equal(it.options.length, 4)
      assert.ok(it.options.includes(r.answers[i]), 'the right colour is one of the four options')
      assert.equal(new Set(it.options).size, 4)
    }
    const html = render('colortextmatching', { puzzleId: 'c1', puzzleType: 'colortextmatching', question: q, answer: '', options: [], difficulty: 'easy' })
    assert.equal((html.match(/<button/g) || []).length, 4, 'four colour buttons')
    assert.match(html, /What COLOR is the text displayed in\?/)
  }
  assert.equal(D.normalizeColorText({ puzzleId: 'c1', question: '{"totalQuestions": 15}', difficulty: 'easy' }).items.length, 15)
  assert.deepEqual(D.normalizeColorText({ puzzleId: 'a', question: '', difficulty: 'easy' }), D.normalizeColorText({ puzzleId: 'a', question: '', difficulty: 'easy' }), 'same id, same rounds')
  // a ready single question or ready items are left alone
  assert.equal(D.normalizeColorText({ puzzleId: 'a', question: 'What colour is the sky?', answer: 'blue', options: ['red', 'blue', 'green', 'pink'] }).mode, 'single')
  assert.equal(D.normalizeColorText({ puzzleId: 'a', question: JSON.stringify({ items: [{ text: 'RED', displayColor: 'blue', options: ['red', 'blue'] }] }), answer: JSON.stringify({ answers: ['blue'] }) }).items.length, 1)
})

test('Memory Squares reads the generator shape (size + [row, col] positions)', () => {
  const html = render('memorysquares', payloads.memorysquares)
  assert.match(html, /Remember the 4 highlighted squares/)
})

test('a failed game chunk is retried, then the page reloads once, then the error reaches the boundary', async () => {
  const L = await server.ssrLoadModule('/src/utils/lazyWithRetry.js')
  const chunkErr = () => new TypeError('Failed to fetch dynamically imported module: https://x/assets/ConduitGame-abc.js')
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) } }
  const base = () => ({ sleep: async () => {}, storage: mem(), reloads: 0 })
  // transient: fails twice, third try works, no reload
  { let n = 0; const d = base(); d.reload = () => { d.reloads++ }
    const v = await L.importWithRecovery(async () => { if (++n <= 2) throw chunkErr(); return 'ok' }, d)
    assert.equal(v, 'ok'); assert.equal(d.reloads, 0) }
  // persistent: reloads once and never settles (the page is going away)
  { const d = base(); d.reload = () => { d.reloads++ }
    const out = await Promise.race([L.importWithRecovery(async () => { throw chunkErr() }, d), new Promise((r) => setTimeout(() => r('pending'), 50))])
    assert.equal(out, 'pending'); assert.equal(d.reloads, 1)
    // a second failure inside the window surfaces the error instead of reloading again
    await assert.rejects(L.importWithRecovery(async () => { throw chunkErr() }, d), /dynamically imported module/)
    assert.equal(d.reloads, 1) }
  // other errors are not retried or reloaded
  { const d = base(); d.reload = () => { d.reloads++ }; let n = 0
    await assert.rejects(L.importWithRecovery(async () => { n++; throw new Error('boom') }, d), /boom/)
    assert.equal(n, 1); assert.equal(d.reloads, 0) }
  assert.ok(L.isChunkLoadError(new Error('error loading dynamically imported module')))
  assert.ok(!L.isChunkLoadError(new Error('Objects are not valid as a React child')))
})
