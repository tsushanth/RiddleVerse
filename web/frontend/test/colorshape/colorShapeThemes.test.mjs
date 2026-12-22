// Color Shape Match themes: every theme maps the six shapes to six distinct symbols, so a board stays one-to-one under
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

test('hard board (12 pairs) fits the 8 colours x 6 symbols', () => assert.ok(8 * T.SHAPES.length >= 12))

test('theme resolution: URL, then storage, then shapes; aliases and junk', () => {
  const store = (v) => () => ({ getItem: () => v })
  assert.equal(T.resolveTheme('?theme=animals', store('space')), 'animals')
  assert.equal(T.resolveTheme('?theme=Sea%20Creatures', store(null)), 'sea')
  assert.equal(T.resolveTheme('?theme=nope', store('space')), 'space')
  assert.equal(T.resolveTheme('', store('bogus')), 'shapes')
  assert.equal(T.resolveTheme('', () => { throw new Error('private') }), 'shapes')
  assert.equal(T.normalizeTheme('fruits'), 'food')
})

test('grid size follows the page level', () => {
  assert.equal(T.gridSizeFor(1), 3)
  assert.equal(T.gridSizeFor(2), 4)
  assert.equal(T.gridSizeFor(3), 5)
  assert.equal(T.gridSizeFor(5), 5)
  assert.equal(T.gridSizeFor('easy'), 3)
  assert.equal(T.gridSizeFor('hard'), 5)
})
