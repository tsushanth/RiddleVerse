// Word Ladder: row 1 (the start word) is shown locked and read-only; the first editable row is row 2 and is highlighted.
// Server-render checks of the markup. Click/type/paste in a real browser are covered by the manual run in the PR.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { lists } from './support.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const clean = (h) => h.replace(/<!-- -->/g, '')
let server, M
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  M = await server.ssrLoadModule('/src/components/puzzles/word/WordLadderPuzzle.jsx')
})
after(async () => { await server?.close() })

const render = (puzzleId = 'p1', difficulty = 'easy') =>
  clean(renderToString(React.createElement(M.Ladder, { lists, puzzle: { puzzleId, difficulty }, onAnswer() {} })))
// The start row: from its opening tag up to the active (editable) row that follows it.
const startRow = (html) => html.slice(html.indexOf('data-testid="ladder-start-row"'), html.indexOf('data-testid="ladder-active-row"'))

test('the start word row is labelled locked, with a lock icon, a text label and aria semantics', () => {
  const row = startRow(render())
  assert.match(row, /role="group"/)
  assert.match(row, /aria-disabled="true"/)
  assert.match(row, /aria-label="Start word, locked: [A-Z]{3,6}"/)
  assert.match(row, /Start word \(locked\)/)
  assert.match(row, /<svg[^>]*aria-hidden="true"/)
  assert.match(row, /data-locked="true"/)
})

test('the locked row cannot take focus or input: no button, input, tabindex, contenteditable, handlers or pointer cursor', () => {
  const row = startRow(render())
  assert.doesNotMatch(row, /<button|<input|<textarea|<select|<a /i)
  assert.doesNotMatch(row, /tabindex|contenteditable|onclick|onkeydown|onpaste|href=/i)
  assert.doesNotMatch(row, /cursor-pointer|hover:/)
  assert.match(row, /cursor-default/)
  assert.ok((row.match(/data-locked-tile="true"/g) || []).length >= 3)
  // the tiles sit in a container hidden from assistive tech, so the row is announced once, as one locked word
  assert.match(row, /<div class="flex gap-1\.5 justify-center" aria-hidden="true">/)
})

test('the locked row shows the start word and comes before every editable tile', () => {
  const html = render()
  const m = html.match(/aria-label="Start word, locked: ([A-Z]+)"/)
  assert.ok(m)
  const tiles = [...startRow(html).matchAll(/data-locked-tile="true"[^>]*>([A-Z])</g)].map((x) => x[1]).join('')
  assert.equal(tiles, m[1])
  assert.ok(html.indexOf('ladder-start-row') < html.indexOf('ladder-active-row'))
  assert.ok(html.indexOf('aria-label="Your word, row 2') > html.indexOf('ladder-start-row'))
  // exactly one editable button per letter, all in the active row
  assert.equal((html.match(/aria-label="Your word, row \d+, letter/g) || []).length, m[1].length)
})

test('helper line is shown above the ladder', () => {
  const html = render()
  assert.match(html, /The first word is locked\. Change one letter per row, starting with row 2\./)
  assert.ok(html.indexOf('ladder-helper') < html.indexOf('ladder-start-row'))
})

test('row 2 is the first editable row, highlighted with a ring and a text pointer, before any move', () => {
  const html = render()
  const active = html.slice(html.indexOf('data-testid="ladder-active-row"'))
  assert.match(active, /Start here: change one letter/)
  assert.match(active, /ring-2/)
  assert.match(active, /aria-label="Your word, row 2, letter 1, [A-Z]\. Press to change this letter"/)
})

test('active row label and row number advance with the player', () => {
  assert.equal(M.activeRowLabel(0), 'Start here: change one letter')
  assert.equal(M.activeRowLabel(1), 'Row 3: change one letter')
  assert.equal(M.activeRowLabel(4), 'Row 6: change one letter')
  const h = clean(renderToString(React.createElement(M.EditableRow, { candidate: 'cot', last: 'cat', selected: 1, onSelect() {}, steps: 2 })))
  assert.match(h, /Row 4: change one letter/)
  assert.match(h, /aria-label="Your word, row 4, letter 2, O, selected\./)
  assert.match(h, /aria-label="Your word, row 4, letter 1, C\./)
  assert.match(h, /ring-2/)
})

test('LockedStartRow upper-cases the word and labels it', () => {
  const h = clean(renderToString(React.createElement(M.LockedStartRow, { word: 'cold' })))
  assert.match(h, /aria-label="Start word, locked: COLD"/)
  assert.equal((h.match(/data-locked-tile/g) || []).length, 4)
})

test('game rules are untouched: one-letter rule, dictionary, scoring and share text still go through the same calls', () => {
  const src = readFileSync(new URL('../../src/components/puzzles/word/WordLadderPuzzle.jsx', import.meta.url), 'utf8')
  assert.match(src, /wl\.rejection\(graph, chain, candidate\)/)
  assert.match(src, /wl\.score\(steps, p\.par, hints\)/)
  assert.match(src, /RiddleVerse Word Ladder \$\{p\.start\.toUpperCase\(\)\} to \$\{p\.target\.toUpperCase\(\)\}: \$\{steps\} steps \(par \$\{p\.par\}\)/)
})
