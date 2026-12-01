import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCrossword, isWordSolved, emptyGrid } from '../../src/components/puzzles/crossword/crosswordModel.js'
import {
  initState, reduce, hintInfo, hintCost, score, currentWord, isLocked, revealedCount,
  HINT_COST_PER_LETTER, BASE_SCORE, MIN_SCORE,
} from '../../src/components/puzzles/crossword/crosswordState.js'
import { SHAPE_A } from './fixtures.mjs'

const model = () => buildCrossword(SHAPE_A, null)
const run = (m, s, ...actions) => actions.reduce((st, a) => reduce(m, st, a), s)
const type = (r, c, letter) => ({ type: 'TYPE', r, c, letter })
const cells = (w) => w.cells.map((x) => `${x.r}-${x.c}`)

test('a new game starts on 1 Across with the cursor on its first cell', () => {
  const m = model()
  const s = initState(m)
  assert.equal(currentWord(m, s).id, '1-across')
  assert.deepEqual(s.active, { r: 0, c: 0 })
  assert.equal(s.direction, 'across')
  assert.equal(initState(m, { selectFirst: false }).active, null)
})

test('clicking a clue selects that word: direction set, cursor on the first empty cell', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'SELECT_WORD', wordId: '2-down' })
  assert.equal(s.direction, 'down')
  assert.deepEqual(s.active, { r: 0, c: 4 })
  assert.deepEqual(cells(currentWord(m, s)), ['0-4', '1-4', '2-4', '3-4', '4-4'])
  // type into the word, leave, come back: cursor lands on the first EMPTY cell, not the first cell
  s = run(m, s, type(0, 4, 'E'), type(1, 4, 'L'))
  s = run(m, s, { type: 'SELECT_WORD', wordId: '3-across' })
  assert.deepEqual(s.active, { r: 4, c: 0 })
  s = run(m, s, { type: 'SELECT_WORD', wordId: '2-down' })
  assert.deepEqual(s.active, { r: 2, c: 4 })
  // a full word: first cell
  s = run(m, s, type(2, 4, 'F'), type(3, 4, 'I'), type(4, 4, 'N'))
  s = run(m, s, { type: 'SELECT_WORD', wordId: '2-down' })
  assert.deepEqual(s.active, { r: 0, c: 4 })
})

test('clicking a square selects its word in the current direction; clicking the selected square toggles Across/Down', () => {
  const m = model()
  let s = initState(m) // 1 Across, cursor (0,0)
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: false })
  assert.equal(currentWord(m, s).id, '1-across')
  assert.deepEqual(s.active, { r: 0, c: 2 })
  // (0,2) only has an across word, so clicking it again cannot toggle
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: true })
  assert.equal(s.direction, 'across')
  // (0,0) has both
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 0, wasActive: false })
  assert.equal(currentWord(m, s).id, '1-across')
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 0, wasActive: true })
  assert.equal(currentWord(m, s).id, '1-down')
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 0, wasActive: true })
  assert.equal(currentWord(m, s).id, '1-across')
  // clicking a square that only runs the other way switches direction to the word that exists
  s = run(m, s, { type: 'CLICK_CELL', r: 2, c: 0, wasActive: false })
  assert.equal(currentWord(m, s).id, '1-down')
  assert.equal(s.direction, 'down')
})

test('keyboard focus on a square never toggles direction', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'FOCUS_CELL', r: 0, c: 0 })
  assert.equal(s.direction, 'across')
  s = run(m, s, { type: 'FOCUS_CELL', r: 4, c: 2 })
  assert.deepEqual(s.active, { r: 4, c: 2 })
  assert.equal(s.direction, 'across')
})

test('block squares are ignored', () => {
  const m = model()
  const s = initState(m)
  assert.equal(run(m, s, { type: 'CLICK_CELL', r: 2, c: 2, wasActive: false }), s)
  assert.equal(run(m, s, { type: 'FOCUS_CELL', r: 2, c: 2 }), s)
})

test('direction toggle: flips when the square has both words, otherwise jumps to the first word that way', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'SET_DIRECTION', dir: 'down' })
  assert.equal(currentWord(m, s).id, '1-down')
  s = run(m, s, { type: 'SET_DIRECTION', dir: 'across' })
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: false }) // across only
  s = run(m, s, { type: 'SET_DIRECTION', dir: 'down' })
  assert.equal(currentWord(m, s).id, '1-down') // first down word
  assert.deepEqual(s.active, { r: 0, c: 0 })
})

test('typing fills the square and moves on inside the word; backspace clears; empty backspace steps back', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, type(0, 0, 'P'))
  assert.equal(s.grid[0][0], 'P')
  assert.deepEqual(s.active, { r: 0, c: 1 })
  s = run(m, s, type(0, 1, ''))
  assert.equal(s.grid[0][1], '')
  assert.deepEqual(s.active, { r: 0, c: 1 })
  s = run(m, s, { type: 'BACKSPACE_EMPTY', r: 0, c: 1 })
  assert.deepEqual(s.active, { r: 0, c: 0 })
  // typing the last letter of a word stays on it
  s = run(m, s, { type: 'SELECT_WORD', wordId: '1-across' }, type(0, 4, 'E'))
  assert.deepEqual(s.active, { r: 0, c: 4 })
})

test('arrow keys set the direction and move to the next square in that line', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'ARROW', r: 0, c: 0, dir: 'down', sign: 1 })
  assert.deepEqual(s.active, { r: 1, c: 0 })
  assert.equal(s.direction, 'down')
  s = run(m, s, { type: 'ARROW', r: 1, c: 0, dir: 'across', sign: 1 }) // (1,1) is a block: skips to (1,4)
  assert.deepEqual(s.active, { r: 1, c: 4 })
})

test('hint letter reveals the selected square, locks it, charges once', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: false })
  const info = hintInfo(m, s)
  assert.equal(info.letter.enabled, true)
  assert.equal(info.letter.cost, HINT_COST_PER_LETTER)
  s = run(m, s, { type: 'HINT_LETTER' })
  assert.equal(s.grid[0][2], 'A')
  assert.equal(isLocked(s, 0, 2), true)
  assert.equal(hintCost(s), 5)
  assert.equal(score(s), BASE_SCORE - 5)
  // cursor moved to the next editable square of the word
  assert.deepEqual(s.active, { r: 0, c: 3 })
  // pressing again on the same square cannot double charge
  const back = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: false })
  assert.equal(hintInfo(m, back).letter.enabled, false)
  assert.match(hintInfo(m, back).letter.reason, /already revealed/)
  const again = run(m, back, { type: 'HINT_LETTER' })
  assert.equal(hintCost(again), 5)
  assert.equal(revealedCount(again), 1)
})

test('a revealed square cannot be overwritten or cleared; typing over it moves on', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: false }, { type: 'HINT_LETTER' })
  s = run(m, s, { type: 'CLICK_CELL', r: 0, c: 2, wasActive: false })
  const typed = run(m, s, type(0, 2, 'Z'))
  assert.equal(typed.grid[0][2], 'A')
  assert.deepEqual(typed.active, { r: 0, c: 3 })
  const cleared = run(m, s, type(0, 2, ''))
  assert.equal(cleared.grid[0][2], 'A')
})

test('hint word reveals the whole active word, charges per new letter, skips letters already revealed', () => {
  const m = model()
  let s = initState(m)
  // wrong letters typed first: the hint replaces them
  s = run(m, s, type(0, 0, 'X'), type(0, 1, 'Y'))
  assert.equal(hintInfo(m, s).word.cost, 5 * HINT_COST_PER_LETTER)
  s = run(m, s, { type: 'HINT_WORD' })
  assert.equal(s.grid[0].join(''), 'PLANE')
  assert.equal(hintCost(s), 25)
  assert.equal(isWordSolved(m, m.byId['1-across'], s.grid), true)
  // the crossing letter (0,0) is now a free, locked part of 1 Down; revealing 1 Down charges only for the other 4
  s = run(m, s, { type: 'SET_DIRECTION', dir: 'down' })
  assert.equal(currentWord(m, s).id, '1-down')
  assert.equal(hintInfo(m, s).word.cost, 4 * HINT_COST_PER_LETTER)
  s = run(m, s, { type: 'HINT_WORD' })
  assert.equal(hintCost(s), 45)
  assert.equal(s.grid.map((r) => r[0]).join(''), 'PEARL')
})

test('hint word is off, free and a no-op once every letter of the word is revealed', () => {
  const m = model()
  let s = initState(m)
  s = run(m, s, { type: 'HINT_WORD' })
  const info = hintInfo(m, s)
  assert.equal(info.word.enabled, false)
  assert.match(info.word.reason, /already revealed/)
  const cost = hintCost(s)
  const again = run(m, s, { type: 'HINT_WORD' })
  assert.equal(again, s)
  assert.equal(hintCost(again), cost)
})

test('hints are off with nothing selected', () => {
  const m = model()
  const s = initState(m, { selectFirst: false })
  const info = hintInfo(m, s)
  assert.equal(info.letter.enabled, false)
  assert.equal(info.word.enabled, false)
  assert.equal(run(m, s, { type: 'HINT_LETTER' }), s)
  assert.equal(run(m, s, { type: 'HINT_WORD' }), s)
})

test('the score never drops below the floor and starts at the base', () => {
  const m = model()
  let s = initState(m)
  assert.equal(score(s), BASE_SCORE)
  for (const id of ['1-across', '1-down', '2-down', '3-across']) s = run(m, s, { type: 'SELECT_WORD', wordId: id }, { type: 'HINT_WORD' })
  assert.equal(revealedCount(s), 16)
  assert.equal(score(s), Math.max(MIN_SCORE, BASE_SCORE - 80))
  assert.equal(emptyGrid(m).length, 5)
})
