// Word Snake: server-rendered checks of the "Words to find" panel in both modes and of the full game's per-difficulty default.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { EASY_REAL, MEDIUM_REAL } from './wordsnakeFixtures.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, Puzzle, ListMod, Logic
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  Puzzle = (await server.ssrLoadModule('/src/components/puzzles/WordSnakePuzzle.jsx')).default
  ListMod = await server.ssrLoadModule('/src/components/puzzles/WordSnakeList.jsx')
  Logic = await server.ssrLoadModule('/src/components/puzzles/wordSnakeLogic.js')
})
after(async () => { await server?.close() })

const words = [
  { word: 'REVEAL', clue: 'Make visible', path: [] },
  { word: 'CENTER', clue: 'Center upon', path: [] },
  { word: 'START', clue: 'Find: START', path: [] },
]
const render = (props) => renderToStaticMarkup(React.createElement(ListMod.WordList, { words, foundWords: [], hintWord: null, ...props }))
const rows = (html) => html.split('<li ').slice(1)

test('Show the words: every word appears, with its clue underneath in smaller text', () => {
  const html = render({ showWords: true })
  for (const w of words.slice(0, 2)) assert.ok(html.includes(`>${w.word}`), w.word)
  assert.ok(html.includes('Make visible') && html.includes('text-xs text-white/60'))
  assert.ok(!html.includes('Find: START'), 'a "Find: WORD" clue is not repeated under the word')
  assert.ok(!/letters, starts with/.test(html))
})

test('Clues only: the clue and the letter count show, the unfound word text does not', () => {
  const html = render({ showWords: false })
  assert.ok(!html.includes('REVEAL') && !html.includes('START'))
  assert.ok(html.includes('Make visible'))
  assert.ok(html.includes('6 letters, starts with <span class="font-bold text-white">R</span>'))
  assert.ok(html.includes('5 letters, starts with <span class="font-bold text-white">S</span>'))
  // a clue that contains its own word is masked, not shown as the answer
  assert.ok(!html.includes('CENTER') && !/Center upon/i.test(html) && html.includes('___ upon'))
  // a placeholder clue still gets a line
  assert.ok(html.includes('Find the hidden word'))
})

test('found words are struck through with a check mark and a Found label in both modes, and the word is revealed', () => {
  for (const showWords of [true, false]) {
    const html = render({ showWords, foundWords: ['REVEAL'] })
    const [first, second] = rows(html)
    assert.ok(first.includes('data-found="true"'))
    assert.ok(first.includes('line-through'))
    assert.ok(first.includes('✓') && first.includes('>Found<') && first.includes('REVEAL') && first.includes('(found)'))
    assert.ok(second.includes('data-found="false"') && !second.includes('line-through'))
  }
})

test('the hinted word says where to look, in words', () => {
  const html = render({ showWords: false, hintWord: 'CENTER' })
  assert.ok(html.includes('Hint: this word starts at the marked letter'))
  assert.equal((html.match(/Hint: this word/g) || []).length, 1)
  assert.ok(!render({ showWords: false, hintWord: 'REVEAL', foundWords: ['REVEAL'] }).includes('Hint: this word'))
})

test('the toggle is a labelled radio group; the chosen option has aria-checked and a check mark', () => {
  const html = renderToStaticMarkup(React.createElement(ListMod.ModeToggle, { mode: 'clues', onChange() {} }))
  assert.match(html, /role="radiogroup"/)
  assert.ok(html.includes('Show the words') && html.includes('Clues only'))
  const buttons = html.split('<button').slice(1)
  assert.equal(buttons.length, 2)
  assert.ok(buttons[0].includes('aria-checked="false"') && !buttons[0].includes('✓'))
  assert.ok(buttons[1].includes('aria-checked="true"') && buttons[1].includes('✓'))
  assert.ok(buttons.every((b) => b.includes('min-h-[44px]')), 'touch-sized')
})

const listHtml = (html) => html.slice(html.indexOf('data-testid="wordsnake-list"'), html.indexOf('</ul>'))

test('the whole game: Easy opens with the words shown, Medium with clues only (no saved choice)', () => {
  const easy = renderToStaticMarkup(React.createElement(Puzzle, { puzzle: EASY_REAL[0], onAnswer() {} }))
  const prepared = Logic.preparePuzzle(EASY_REAL[0])
  const easyList = listHtml(easy)
  for (const w of prepared.words) assert.ok(easyList.includes(w.word), `Easy list shows ${w.word}`)
  assert.ok(easy.includes('aria-checked="true" data-mode="show"'))
  assert.ok(easy.includes('0 of 4 found'))
  assert.ok(easy.includes('4:00'), 'Easy timer')

  const med = renderToStaticMarkup(React.createElement(Puzzle, { puzzle: MEDIUM_REAL[0], onAnswer() {} }))
  const medList = listHtml(med)
  for (const w of Logic.parsePuzzle(MEDIUM_REAL[0]).words) assert.ok(!medList.includes(w.word), `Medium list hides ${w.word}`)
  assert.ok(/8 letters, starts with/.test(medList))
  assert.ok(med.includes('aria-checked="true" data-mode="clues"'))
  assert.ok(med.includes('0 of 6 found'))
  assert.ok(med.includes('3:00'), 'Medium timer unchanged')
})

test('the grid renders one labelled button per cell with row and column data', () => {
  const html = renderToStaticMarkup(React.createElement(Puzzle, { puzzle: EASY_REAL[1], onAnswer() {} }))
  assert.equal((html.match(/data-row="\d+" data-col="\d+"/g) || []).length, 36)
  assert.equal((html.match(/aria-label="Row \d+, column \d+, [A-Z]/g) || []).length, 36)
  assert.ok(html.includes('Hint: mark where a word starts'))
  assert.ok(html.includes('Drag or tap touching letters to spell a word.'))
})
