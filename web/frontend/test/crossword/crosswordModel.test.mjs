import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCrossword, wordAt, activeWordFor, firstTargetCell, isWordSolved, countEmpty, firstEmptyCell, isGridCorrect, emptyGrid,
} from '../../src/components/puzzles/crossword/crosswordModel.js'
import { SHAPE_A, SHAPE_B } from './fixtures.mjs'

test('shape A (backend/Android/iOS): words become numbered across and down clues with their cells', () => {
  const m = buildCrossword(SHAPE_A, ['PLANE', 'PEARL', 'ELFIN', 'LEMON'])
  assert.equal(m.rows, 5)
  assert.equal(m.cols, 5)
  assert.deepEqual(m.across.map((w) => [w.number, w.answer, w.clue]), [[1, 'PLANE', 'Flying vehicle'], [3, 'LEMON', 'Yellow citrus fruit']])
  assert.deepEqual(m.down.map((w) => [w.number, w.answer]), [[1, 'PEARL'], [2, 'ELFIN']])
  assert.equal(m.numbers['0-0'], 1)
  assert.equal(m.numbers['0-4'], 2)
  assert.equal(m.numbers['4-0'], 3)
  // blank '_' cells are not squares; only cells covered by a word are
  assert.equal(m.white[1][1], false)
  assert.equal(m.white[1][0], true)
  assert.equal(m.solution[4][4], 'N')
  assert.deepEqual(m.byId['2-down'].cells.map((x) => `${x.r}-${x.c}`), ['0-4', '1-4', '2-4', '3-4', '4-4'])
})

test('shape B (older web shape): words are found from the grid and clues matched by number', () => {
  const m = buildCrossword(SHAPE_B, null)
  assert.deepEqual(m.across.map((w) => [w.number, w.answer, w.clue]), [[1, 'CAT', 'Feline'], [3, 'WEB', 'Spider network']])
  assert.deepEqual(m.down.map((w) => [w.number, w.answer, w.clue]), [[1, 'COW', 'Farm animal'], [2, 'TAB', 'Pull-tab']])
  assert.equal(m.white[1][1], false)
})

test('shape B takes the solution from an answer grid when one is given', () => {
  const q = { ...SHAPE_B, matrix: [['', '', ''], ['', '#', ''], ['', '', '']] }
  const m = buildCrossword(q, { grid: SHAPE_B.matrix })
  assert.equal(m.byId['1-across'].answer, 'CAT')
})

test('unplayable data gives null instead of throwing', () => {
  assert.equal(buildCrossword(null, null), null)
  assert.equal(buildCrossword({}, null), null)
  assert.equal(buildCrossword({ words: [{ word: 'AB', direction: 'sideways', startX: 0, startY: 0 }] }, null), null)
  assert.equal(buildCrossword({ matrix: [] }, null), null)
})

test('a word that disagrees with the matrix at a crossing still loads, the matrix letter wins', () => {
  const q = {
    matrix: [['C', 'A', 'T'], ['A', '_', '_'], ['R', '_', '_']],
    words: [
      { word: 'CAT', hint: 'a', startX: 0, startY: 0, direction: 'horizontal' },
      { word: 'DAR', hint: 'b', startX: 0, startY: 0, direction: 'vertical' },
    ],
  }
  const m = buildCrossword(q, null)
  assert.equal(m.solution[0][0], 'C')
})

test('wordAt / activeWordFor fall back to the only direction that exists', () => {
  const m = buildCrossword(SHAPE_A, null)
  assert.equal(wordAt(m, 0, 0, 'across').id, '1-across')
  assert.equal(wordAt(m, 0, 0, 'down').id, '1-down')
  assert.equal(wordAt(m, 2, 0, 'across'), null)
  assert.equal(activeWordFor(m, { r: 2, c: 0 }, 'across').id, '1-down')
  assert.equal(activeWordFor(m, null, 'across'), null)
})

test('firstTargetCell: first empty cell of the word, or the first cell when it is full', () => {
  const m = buildCrossword(SHAPE_A, null)
  const w = m.byId['1-across']
  const g = emptyGrid(m)
  assert.deepEqual(firstTargetCell(w, g), { r: 0, c: 0 })
  g[0][0] = 'P'; g[0][1] = 'L'
  assert.deepEqual(firstTargetCell(w, g), { r: 0, c: 2 })
  for (let c = 0; c < 5; c++) g[0][c] = 'X'
  assert.deepEqual(firstTargetCell(w, g), { r: 0, c: 0 })
})

test('solved state needs every letter equal to the solution; grid helpers', () => {
  const m = buildCrossword(SHAPE_A, null)
  const g = emptyGrid(m)
  const w = m.byId['1-across']
  assert.equal(isWordSolved(m, w, g), false)
  'PLANE'.split('').forEach((ch, c) => { g[0][c] = ch })
  assert.equal(isWordSolved(m, w, g), true)
  g[0][4] = 'X'
  assert.equal(isWordSolved(m, w, g), false)
  assert.equal(countEmpty(m, emptyGrid(m)), 16) // 5+5+3+3 shared corners: 16 squares
  assert.deepEqual(firstEmptyCell(m, g), { r: 1, c: 0 })
  const full = emptyGrid(m)
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (m.white[r][c]) full[r][c] = m.solution[r][c]
  assert.equal(isGridCorrect(m, full), true)
  full[2][0] = 'Z'
  assert.equal(isGridCorrect(m, full), false)
})
