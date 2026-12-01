// Server-render check of the crossword markup: what a keyboard and screen-reader user is given.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SHAPE_A, SHAPE_B } from './fixtures.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, C
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  C = await server.ssrLoadModule('/src/components/puzzles/CrosswordPuzzle.jsx')
})
after(async () => { await server?.close() })

const render = (question, answer = '') =>
  renderToStaticMarkup(React.createElement(C.default, { puzzle: { puzzleId: 't', question: JSON.stringify(question), answer, timer: '5:00' }, onAnswer() {} }))

test('every clue is a real button inside a list, the first clue is marked current, nothing is a clickable paragraph', () => {
  const html = render(SHAPE_A)
  const clueButtons = html.match(/<button[^>]*data-clue="[^"]+"[^>]*>/g) || []
  assert.equal(clueButtons.length, 4)
  assert.ok(clueButtons.every((b) => /type="button"/.test(b)))
  assert.equal((html.match(/aria-current="true"/g) || []).length, 1)
  const current = clueButtons.filter((b) => /aria-current="true"/.test(b))
  assert.equal(current.length, 1)
  assert.match(current[0], /data-clue="1-across"/)
  assert.match(html, /<section aria-label="Across clues"><h3[^>]*>Across<\/h3><ul/)
  assert.match(html, /<section aria-label="Down clues"><h3[^>]*>Down<\/h3><ul/)
  assert.match(html, /cursor-pointer/)
})

test('the instruction line, current-clue bar, direction toggle and both hints are on screen from the start', () => {
  const html = render(SHAPE_A)
  assert.match(html, /Tap a clue to jump to it in the grid\. Need help\? Press Hint\./)
  assert.match(html, /1 Across \(5 letters\):<\/span> <span>Flying vehicle/)
  assert.match(html, /aria-pressed="true"[^>]*>✓ Across/)
  assert.match(html, /aria-pressed="false"[^>]*>Down/)
  assert.match(html, /data-testid="hint-letter"[^>]*>Hint: reveal this letter \(-5 pts\)/)
  assert.match(html, /data-testid="hint-word"[^>]*>Hint: reveal this word \(-25 pts\)/)
  assert.match(html, /Puzzle score: <span[^>]*>100<\/span> of 100/)
  assert.doesNotMatch(html, /Stuck\? Tap Hint/) // only after the active word sits untouched
})

test('grid squares have names, the selected word is announced and Check explains why it waits', () => {
  const html = render(SHAPE_A)
  assert.match(html, /aria-label="Row 1, column 1, clue number 1, empty, in the selected word"/)
  assert.match(html, /aria-label="Row 2, column 1, empty"/) // not in the selected across word
  assert.match(html, /aria-label="Crossword grid, 5 rows by 5 columns"/)
  assert.match(html, /16 squares are still empty/)
})

test('older shape renders too, with clues taken from the lists', () => {
  const html = render(SHAPE_B)
  assert.match(html, /1 Across \(3 letters\):<\/span> <span>Feline/)
  assert.match(html, /Pull-tab/)
})

test('unparseable data shows the friendly puzzle fallback (from #169)', () => {
  assert.match(render({ nothing: true }), /This puzzle could not be loaded\./)
  assert.match(render({ matrix: 'oops', acrossClues: 5 }), /This puzzle could not be loaded\./)
})
