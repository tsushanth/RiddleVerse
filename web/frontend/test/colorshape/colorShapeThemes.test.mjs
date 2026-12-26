// Pair Match (type colorshapematching) themes: every theme maps the six shapes to six distinct symbols, so a board stays one-to-one under
// any theme (matching is colour plus symbol); URL beats the saved choice; the page's level picks the board size.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../../src/components/puzzles/colorShapeThemes.js'

test('each emoji theme has six distinct symbols and names', () => {
  assert.ok(T.THEMES.length >= 7)
  for (const t of T.THEMES.filter((x) => x.symbols)) {
    assert.equal(t.symbols.length, T.SHAPES.length, t.id)
    assert.equal(new Set(t.symbols.map(([g]) => g)).size, T.SHAPES.length, `${t.id} glyphs`)
    assert.equal(new Set(t.symbols.map(([, n]) => n)).size, T.SHAPES.length, `${t.id} names`)
  }
})

test('symbols map shape index one-to-one; Shapes draws with CSS', () => {
  assert.deepEqual(T.symbolFor('shapes', 'star'), { glyph: null, name: 'star' })
  assert.equal(T.symbolFor('animals', 'circle').name, 'elephant')
  assert.equal(T.cardLabel('animals', { shape: 'square', colorName: 'Red' }), 'Red giraffe')
  for (const t of T.THEMES) assert.equal(new Set(T.SHAPES.map((s) => T.symbolFor(t.id, s).name)).size, 6, t.id)
})

test('master board (18 pairs) fits the 8 colours x 6 symbols', () => assert.ok(8 * T.SHAPES.length >= 18))

test('theme resolution: URL, then storage, then shapes; aliases and junk', () => {
  const store = (v) => () => ({ getItem: () => v })
  assert.equal(T.resolveTheme('?theme=animals', store('space')), 'animals')
  assert.equal(T.resolveTheme('?theme=Sea%20Creatures', store(null)), 'sea')
  assert.equal(T.resolveTheme('?theme=nope', store('space')), 'space')
  assert.equal(T.resolveTheme('', store('bogus')), 'shapes')
  assert.equal(T.resolveTheme('', () => { throw new Error('private') }), 'shapes')
  assert.equal(T.normalizeTheme('fruits'), 'food')
})

test('every level is a full rectangle with an even card count (no empty cell)', () => {
  const sizes = [1, 2, 3, 4, 5].map((l) => T.boardFor(l))
  assert.deepEqual(sizes.map(({ cols, rows }) => `${cols}x${rows}`), ['4x3', '4x4', '5x4', '6x5', '6x6'])
  for (const b of sizes) {
    assert.equal((b.cols * b.rows) % 2, 0)
    assert.equal(b.pairs * 2, b.cols * b.rows)
    assert.ok(b.pairs <= 8 * T.SHAPES.length)
  }
  assert.deepEqual(T.boardFor('easy'), T.boardFor(1))
  assert.deepEqual(T.boardFor('hard'), T.boardFor(3))
  assert.deepEqual(T.boardFor('Master'), T.boardFor(5))
  assert.deepEqual(T.boardFor(undefined), T.boardFor(2))
  assert.deepEqual(T.boardFor('9'), T.boardFor(5))
})

test('every colour reads on the card face (at least 3:1)', () => {
  for (const c of T.COLORS) assert.ok(T.contrastRatio(c, T.CARD_FACE) >= 3, `${c} ${T.contrastRatio(c, T.CARD_FACE).toFixed(2)}`)
  assert.equal(new Set(T.COLORS).size, T.COLOR_NAMES.length)
})

test('timer grows with the board', () => {
  assert.equal(T.timerFor(6), '1:30')
  assert.equal(T.timerFor(8), '2:00')
  assert.equal(T.timerFor(18), '4:30')
})

test('fitBoard turns the board to the box and caps the card size', () => {
  const wide = T.fitBoard({ cols: 6, rows: 5 }, 600, 300)
  assert.deepEqual([wide.cols, wide.rows], [6, 5])
  const tall = T.fitBoard({ cols: 6, rows: 5 }, 300, 600)
  assert.deepEqual([tall.cols, tall.rows], [5, 6])
  assert.ok(tall.cell * 6 + 5 * 6 <= 600 && tall.cell * 5 + 4 * 6 <= 300)
  assert.equal(T.fitBoard({ cols: 4, rows: 3 }, 2000, 2000).cell, 88)
  assert.deepEqual(T.fitBoard({ cols: 6, rows: 5 }, 620, 670), { cols: 6, rows: 5, cell: 88 }) // capped both ways: stays wide
})
