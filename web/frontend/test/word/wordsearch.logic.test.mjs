// Word Search: straight-line selection (drag snapping, tap sequences, take-back) and the cell colours shared with Word Snake.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from '../../src/components/puzzles/wordSearchLogic.js'
import { CELL_TONE, BADGE_TONE, cellState, cellTone } from '../../src/components/puzzles/wordGridTones.js'

const GRID = [
  ['C', 'A', 'T', 'X', 'X'],
  ['X', 'O', 'X', 'X', 'X'],
  ['X', 'X', 'W', 'X', 'X'],
  ['D', 'O', 'G', 'X', 'X'],
  ['X', 'X', 'X', 'X', 'X'],
]
const WORDS = ['CAT', 'COW', 'DOG']
const at = (row, col) => ({ row, col })
const cells = (sel) => sel.map((c) => `${c.row},${c.col}`).join(' ')

test('lineCells: rows, columns and diagonals run start to end', () => {
  assert.equal(cells(L.lineCells(at(0, 0), at(0, 2), 5, 5)), '0,0 0,1 0,2')
  assert.equal(cells(L.lineCells(at(3, 0), at(0, 0), 5, 5)), '3,0 2,0 1,0 0,0')
  assert.equal(cells(L.lineCells(at(0, 0), at(2, 2), 5, 5)), '0,0 1,1 2,2')
  assert.equal(cells(L.lineCells(at(2, 2), at(2, 2), 5, 5)), '2,2')
})

test('lineCells: a wandering drag snaps to the nearest straight line and stops at the edge', () => {
  assert.equal(cells(L.lineCells(at(0, 0), at(1, 3), 5, 5)), '0,0 0,1 0,2 0,3')
  assert.equal(cells(L.lineCells(at(0, 0), at(3, 2), 5, 5)), '0,0 1,1 2,2 3,3')
  assert.equal(cells(L.lineCells(at(3, 3), at(4, 6), 5, 5)), '3,3 3,4')
  for (const [r, c] of [[4, 1], [1, 4], [2, 3], [4, 4], [0, 3]]) {
    const run = L.lineCells(at(0, 0), at(r, c), 5, 5)
    const dr = run[1].row - run[0].row, dc = run[1].col - run[0].col
    run.forEach((x, i) => assert.deepEqual(x, at(i * dr, i * dc), `${r},${c}`))
  }
})

test('tap sequence: first letter, then letters one by one along the line, finds the word', () => {
  let s = L.pressCell([], at(0, 0), 5, 5).sel
  s = L.pressCell(s, at(0, 1), 5, 5).sel
  assert.equal(L.checkSelection(GRID, s, WORDS, [], 'auto').status, 'pending')
  s = L.pressCell(s, at(0, 2), 5, 5).sel
  assert.deepEqual(L.checkSelection(GRID, s, WORDS, [], 'auto'), { status: 'found', word: 'CAT' })
})

test('tap-tap: first and last letter select the whole line between them', () => {
  const s = L.pressCell([at(0, 0)], at(2, 2), 5, 5).sel
  assert.equal(L.spell(GRID, s), 'COW')
  assert.deepEqual(L.checkSelection(GRID, s, WORDS, [], 'auto'), { status: 'found', word: 'COW' })
})

test('a tap off the line starts a new word; a tap on the last letter takes it back', () => {
  assert.equal(cells(L.pressCell([at(0, 0), at(0, 1)], at(2, 1), 5, 5).sel), '2,1')
  const r = L.pressCell([at(0, 0), at(0, 1)], at(0, 1), 5, 5)
  assert.equal(r.tapUndo, true)
  assert.equal(cells(L.releaseGesture(r.sel, { moved: false, tapUndo: true }).sel), '0,0')
})

test('drag: always from the pressed letter; a finished drag is committed; words read either way', () => {
  assert.equal(L.spell(GRID, L.dragTo(at(3, 2), at(3, 0), 5, 5)), 'GOD')
  assert.deepEqual(L.checkSelection(GRID, L.dragTo(at(3, 2), at(3, 0), 5, 5), WORDS, [], 'commit'), { status: 'found', word: 'DOG' })
  assert.equal(L.checkSelection(GRID, L.dragTo(at(0, 0), at(4, 0), 5, 5), WORDS, [], 'commit').status, 'wrong')
  assert.equal(L.checkSelection(GRID, [at(0, 0), at(0, 1)], WORDS, [], 'commit').status, 'clear')
  assert.equal(L.checkSelection(GRID, L.dragTo(at(0, 0), at(0, 2), 5, 5), WORDS, ['CAT'], 'commit').status, 'wrong')
})

test('nextCells: neighbours of one letter, then the next letter along the line', () => {
  assert.equal(L.nextCells([at(0, 0)], 5, 5).length, 3)
  assert.equal(cells(L.nextCells([at(0, 0), at(1, 1)], 5, 5)), '2,2')
  assert.equal(L.nextCells([at(0, 3), at(0, 4)], 5, 5).length, 0)
})

// WCAG contrast of the fills against the plain tile, at both ends of the page gradient (#667eea to #764ba2).
const TW = { 'sky-300': '#7dd3fc', 'sky-950': '#082f49', 'green-300': '#86efac', 'green-950': '#052e16', 'yellow-300': '#fde047', 'yellow-950': '#422006' }
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
const over = (fg, alpha, bg) => bg.map((v, i) => Math.round(fg[i] * alpha + v * (1 - alpha)))

test('marked letters: 3:1 against a plain tile anywhere on the gradient, 4.5:1 for the letter; three distinct hues', () => {
  const tone = (state, prefix) => CELL_TONE[state].split(' ').find((c) => c.startsWith(prefix)).replace(prefix, '')
  for (const stop of ['#667eea', '#764ba2']) {
    const idle = over([0, 0, 0], 0.2, rgb(stop))
    assert.ok(ratio([255, 255, 255], idle) >= 4.5, `plain letter on ${stop}`)
    for (const state of ['selected', 'found', 'hint']) {
      const fill = rgb(TW[tone(state, 'bg-')])
      const ink = rgb(TW[tone(state, 'text-')])
      assert.ok(ratio(fill, idle) >= 3, `${state} vs plain tile on ${stop}: ${ratio(fill, idle).toFixed(2)}`)
      assert.ok(ratio(ink, fill) >= 4.5, `${state} letter`)
      assert.equal(BADGE_TONE[state], `text-${tone(state, 'text-')}`)
    }
  }
  assert.equal(new Set(['selected', 'found', 'hint'].map((s) => tone(s, 'bg-').split('-')[0])).size, 3)
  assert.equal(cellState({ selected: true, found: true, hint: true }), 'selected')
  assert.equal(cellState({ found: true, hint: true }), 'hint')
  assert.equal(cellState({ found: true }), 'found')
  assert.equal(cellState({}), 'idle')
  assert.equal(cellTone('idle', true), CELL_TONE.candidate)
  assert.equal(cellTone('found', true), CELL_TONE.found)
})
