// A puzzle whose data is not the shape a game expects, or whose render crashes, must show a message with Reload and
// Back to puzzles, never a blank page. Word Search went blank in production because the generator stores
// words as [{ word, hint, direction, length }] and the game rendered those objects as React children.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, WS, Crypto, Cross, Fallback, WSData, CryptoData, Renderer
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  WS = (await server.ssrLoadModule('/src/components/puzzles/WordSearchPuzzle.jsx')).default
  Crypto = (await server.ssrLoadModule('/src/components/puzzles/CryptowordPuzzle.jsx')).default
  Cross = (await server.ssrLoadModule('/src/components/puzzles/CrosswordPuzzle.jsx')).default
  Fallback = await server.ssrLoadModule('/src/components/puzzles/PuzzleFallback.jsx')
  WSData = await server.ssrLoadModule('/src/components/puzzles/wordSearchData.js')
  CryptoData = await server.ssrLoadModule('/src/components/puzzles/cryptowordData.js')
  Renderer = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
})
after(async () => { await server?.close() })

const WORDS = ['CAT', 'DOG', 'BIRD']
const grid = () => Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, c) => 'XZQJKV'[(r * 3 + c) % 6])).map((row, i) => { if (WORDS[i]) [...WORDS[i]].forEach((ch, c) => { row[c] = ch }); return row })
// What backend/services/wordSearchGeneratorService.js formatForStandardStorage() stores and /api/puzzles/daily serves.
const SERVER_PAYLOAD = { matrix: grid(), words: WORDS.map((w) => ({ word: w, hint: `hint ${w}`, direction: 'horizontal', length: w.length })), width: 6, height: 6, instructions: 'Find all the hidden words in the grid' }
const puzzle = (question, extra = {}) => ({ puzzleId: 'p1', puzzleType: 'wordsearch', question, answer: '[]', hint: '', timer: '3:00', options: [], ...extra })
const render = (C, p) => renderToStaticMarkup(React.createElement(C, { puzzle: p, onAnswer() {} }))
const strip = (h) => h.replace(/<!-- -->/g, '')

test('word search: the stored server payload (word objects) renders its grid and word list instead of crashing', () => {
  for (const q of [JSON.stringify(SERVER_PAYLOAD), SERVER_PAYLOAD, JSON.stringify(JSON.stringify(SERVER_PAYLOAD)), JSON.stringify({ question: JSON.stringify(SERVER_PAYLOAD), hint: 'x' })]) {
    const html = strip(render(WS, puzzle(q)))
    assert.match(html, /Find 3 words/)
    for (const w of WORDS) assert.ok(html.includes(`>${w}</span>`), `word ${w} listed`)
    assert.equal((html.match(/data-row=/g) || []).length, 36)
    assert.doesNotMatch(html, /Reload/)
  }
})

test('word search: every older shape still renders', () => {
  const shapes = [
    { grid: grid(), words: WORDS },
    { matrix: grid(), words: WORDS },
    { grid: grid(), wordList: WORDS },
    { matrix: grid().map((r) => r.join('')), words: WORDS }, // rows written as strings
    { matrix: grid(), words: 'cat, dog, bird' }, // words as one string, lower case
    { matrix: grid().map((r, i) => (i === 5 ? r.map(() => null) : r)), words: WORDS }, // empty cells
  ]
  for (const s of shapes) {
    const n = WSData.normalizeWordSearch(JSON.stringify(s))
    assert.deepEqual(n.words, WORDS, JSON.stringify(s).slice(0, 40))
    assert.equal(n.grid.length, 6)
    assert.ok(n.grid.every((r) => r.length === 6 && r.every((c) => typeof c === 'string')))
    assert.match(render(WS, puzzle(JSON.stringify(s))), /Find 3 words/)
  }
})

test('word search: unreadable data shows the fallback with Reload and Back to puzzles', () => {
  for (const q of ['', null, undefined, 'not json', '[]', '{}', JSON.stringify({ matrix: grid() }), JSON.stringify({ matrix: 'x', words: WORDS }), JSON.stringify({ matrix: [1, 2], words: WORDS }), JSON.stringify({ matrix: grid(), words: [{ hint: 'no word' }, 5, null] })]) {
    assert.equal(WSData.normalizeWordSearch(q), null, String(q))
    const html = render(WS, puzzle(q))
    assert.match(html, /role="alert"/)
    assert.match(html, />Reload</)
    assert.match(html, /href="\/"[^>]*>Back to puzzles</)
    assert.doesNotMatch(html, /Could not parse/)
  }
})

test('cryptoword: question and answer as JSON strings or objects, optional parts missing or wrong', () => {
  const q = { encrypted: '8-5-12-12-15', mapping: { 8: 'h' } }
  const a = { mapping: { 8: 'H', 5: 'E', 12: 'L', 15: 'O' } }
  const forms = [[JSON.stringify(q), JSON.stringify(a)], [q, a], [JSON.stringify(q), 'HELLO'], [JSON.stringify({ encrypted: q.encrypted }), undefined], [{ cipher: q.encrypted, mapping: 'bad' }, null], [{ text: q.encrypted, key: { 1: 5, 8: 'h' } }, 42], [q.encrypted, '']]
  for (const [qq, aa] of forms) {
    const r = CryptoData.parseCryptoword({ question: qq, answer: aa })
    assert.equal(r.encryptedText, '8-5-12-12-15')
    assert.ok(Object.values(r.mapping).every((v) => typeof v === 'string'))
    const html = strip(render(Crypto, puzzle(qq, { puzzleType: 'cryptoword', answer: aa })))
    assert.doesNotMatch(html, /Reload/)
    assert.match(html, /<input/)
  }
  assert.deepEqual(CryptoData.parseCryptoword({ question: JSON.stringify(q) }).mapping, { 8: 'H' })
})

test('cryptoword: no puzzle data (the empty puzzle the page falls back to) shows the fallback, not "Could not parse"', () => {
  for (const [qq, aa] of [['', ''], [null, null], [{}, {}], ['[]', '[]'], ['?! ...', ''], [{ encrypted: { nested: true } }, '']]) {
    assert.equal(CryptoData.parseCryptoword({ question: qq, answer: aa }).encryptedText, '')
    const html = render(Crypto, puzzle(qq, { puzzleType: 'cryptoword', answer: aa }))
    assert.match(html, />Reload</)
    assert.match(html, />Back to puzzles</)
    assert.doesNotMatch(html, /Could not parse/)
  }
})

test('cryptoword: the backend stores type crypto as the plain quote (question) and author (answer); the cipher is built here', () => {
  const quote = 'Be the change you wish to see in 1984.'
  const mk = (id) => ({ puzzleId: id, puzzleType: 'crypto', question: quote, answer: 'Mahatma Gandhi', hint: 'Quote by Gandhi' })
  const r = CryptoData.parseCryptoword(mk('q1'))
  assert.match(r.encryptedText, /\d/)
  assert.doesNotMatch(r.encryptedText, /[A-Za-z]/)
  assert.ok(!r.encryptedText.includes('1984'), 'digits of the quote are dropped, not turned into cells')
  assert.ok(r.encryptedText.endsWith('.'), 'punctuation is kept')
  assert.equal(Object.keys(r.mapping).length, 3)
  // decoding the cipher with the answer mapping gives the quote back
  const decoded = r.encryptedText.replace(/\d+/g, (n) => r.correctMapping[n]).replace(/-/g, '').replace(/ \/ /g, ' ')
  assert.equal(decoded, 'BE THE CHANGE YOU WISH TO SEE IN .')
  for (const [n, l] of Object.entries(r.mapping)) assert.equal(r.correctMapping[n], l)
  assert.deepEqual(CryptoData.parseCryptoword(mk('q1')), r, 'same puzzle, same cipher on every load')
  assert.notEqual(CryptoData.parseCryptoword(mk('q2')).encryptedText, r.encryptedText)
  const html = strip(render(Crypto, puzzle(quote, { puzzleId: 'q1', puzzleType: 'crypto', answer: 'Mahatma Gandhi' })))
  assert.match(html, /<input/)
  assert.doesNotMatch(html, /Reload/)
  assert.equal(CryptoData.parseCryptoword({ puzzleId: 'x', question: 'a1', answer: '' }).encryptedText, '', 'fewer than 3 letters is not a puzzle')
})

test('crossword: a grid or clues of the wrong type show the fallback or render, never throw', () => {
  for (const q of ['', '{}', JSON.stringify({ matrix: 'abc' }), JSON.stringify({ matrix: { a: 1 } }), JSON.stringify({ matrix: [['A', '#']], across: 'x', down: { a: 1 } })]) {
    const html = render(Cross, puzzle(q, { puzzleType: 'crossword' }))
    assert.ok(html.length > 0)
    assert.doesNotMatch(html, /Could not parse/)
  }
})

test('error boundary: a render crash becomes a message with Reload and a Back to puzzles link', () => {
  const B = Fallback.PuzzleErrorBoundary
  const err = new Error('boom')
  assert.deepEqual(B.getDerivedStateFromError(err), { error: err })
  const b = new B({ puzzleType: 'wordsearch', resetKey: 'a', children: 'child' })
  assert.equal(b.render(), 'child') // healthy: renders its children untouched
  b.state = { ...b.state, ...B.getDerivedStateFromError(err) }
  const html = renderToStaticMarkup(b.render())
  assert.match(html, /role="alert"/)
  assert.match(html, /Something went wrong with this puzzle/)
  assert.match(html, /<button[^>]*>Reload<\/button>/)
  assert.match(html, /<a href="\/"[^>]*>Back to puzzles<\/a>/)
  // a new puzzle clears the error
  assert.deepEqual(B.getDerivedStateFromProps({ resetKey: 'b' }, { error: err, resetKey: 'a' }), { error: null, resetKey: 'b' })
  assert.equal(B.getDerivedStateFromProps({ resetKey: 'a' }, { error: err, resetKey: 'a' }), null)
})

test('back link: public play pages go to /play, the signed-in app to the home page', () => {
  assert.equal(Fallback.backToPuzzlesHref('/play/wordhive'), '/play')
  assert.equal(Fallback.backToPuzzlesHref('/play'), '/play')
  assert.equal(Fallback.backToPuzzlesHref('/puzzle/wordsearch'), '/')
  assert.equal(Fallback.backToPuzzlesHref('/playground'), '/')
  assert.equal(Fallback.backToPuzzlesHref(undefined), '/')
  assert.match(renderToStaticMarkup(React.createElement(Fallback.PuzzleFallbackView, { backHref: '/play' })), /href="\/play"/)
})

test('PuzzleRenderer wraps every game in the boundary and renders the stored word search payload end to end', () => {
  const src = fs.readFileSync(path.join(root, 'src/components/puzzles/PuzzleRenderer.jsx'), 'utf8')
  assert.match(src, /<PuzzleErrorBoundary[^>]*>\s*<Component/)
  const html = strip(renderToStaticMarkup(React.createElement(Renderer.default, { puzzleType: 'wordsearch', puzzle: puzzle(JSON.stringify(SERVER_PAYLOAD)), onAnswer() {} })))
  assert.match(html, /Find 3 words/)
})
