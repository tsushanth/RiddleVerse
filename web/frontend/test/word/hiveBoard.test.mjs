// The shared Word Hive picture (HiveBoard.jsx): the tutorial and the real game both draw through it.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
let server, M
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  M = await server.ssrLoadModule('/src/components/puzzles/word/HiveBoard.jsx')
})
after(async () => { await server?.close() })

const LETTERS = ['R', 'E', 'T', 'A', 'I', 'N', 'S']
const cells = (over = {}) => LETTERS.map((letter, i) => ({ letter, centre: i === 3, ...(over[i] || {}) }))
const html = (props) => renderToStaticMarkup(React.createElement(M.default, { cells: cells(), onCell() {}, ...props }))

// Call the component once with a stub hook dispatcher so its element tree can be walked and its click handlers called.
function shallow(props) {
  const internals = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher
  const prev = internals.current
  internals.current = { useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect() {} }
  try { return M.default({ cells: cells(), onCell() {}, ...props }) } finally { internals.current = prev }
}
function* walk(node) {
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return }
  if (!node || typeof node !== 'object') return
  yield node
  yield* walk(node.props?.children)
}
const buttons = (props) => [...walk(shallow(props))].filter((n) => n.type === 'button')

test('renders seven hexagon buttons in rows of 2, 3 and 2, with the letters from props', () => {
  const h = html({})
  assert.equal((h.match(/<button /g) || []).length, 7)
  assert.equal((h.match(/clip-path:polygon\(50% 0%, 100% 25%/g) || []).length, 7)
  const rows = h.split('class="flex gap-1"').slice(1).map((r) => (r.match(/<button /g) || []).length)
  assert.deepEqual(rows, [2, 3, 2])
  const shown = [...h.matchAll(/<span aria-hidden="true" class="relative">(.)<\/span>/g)].map((m) => m[1])
  assert.deepEqual(shown, LETTERS)
  const other = renderToStaticMarkup(React.createElement(M.default, { cells: ['Q', 'U', 'I', 'Z', 'X', 'O', 'W'].map((letter, i) => ({ letter, centre: i === 3 })), onCell() {} }))
  assert.match(other, />Z<\/span>/)
})

test('exactly one centre cell, gold, with an accessible name; the others are named by letter', () => {
  const b = buttons({})
  const names = b.map((n) => n.props['aria-label'])
  assert.deepEqual(names, ['Letter R', 'Letter E', 'Letter T', 'Letter A, centre letter', 'Letter I', 'Letter N', 'Letter S'])
  assert.equal(b.filter((n) => n.props['data-centre'] === 'true').length, 1)
  assert.match(html({}), /background:#FFB020;color:#3B2A00/)
  // a caller-supplied label (the tutorial passes its spoken description) wins
  const custom = buttons({ cells: cells({ 0: { label: 'Row 1 column 1, letter R, tap here' } }) })
  assert.equal(custom[0].props['aria-label'], 'Row 1 column 1, letter R, tap here')
})

test('selected cells use the purple and the dark gold of the tutorial', () => {
  const h = html({ cells: cells({ 0: { selected: true }, 3: { selected: true } }) })
  assert.match(h, /background:#8B5CF6/)
  assert.match(h, /background:#E08A00/)
})

test('tapping a cell calls the handler with its index; disabled cells cannot be tapped', () => {
  const seen = []
  const b = buttons({ onCell: (i) => seen.push(i) })
  b.forEach((n) => n.props.onClick())
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6])
  assert.ok(b.every((n) => n.props.disabled === false))
  assert.match(html({ disabled: true }), /<button [^>]*disabled/)
})

test('the game look marks the centre with a star and outline (not colour alone); the tutorial look does not change', () => {
  const game = html({ enhanced: true })
  assert.equal((game.match(/★/g) || []).length, 1)
  assert.match(game, /<polygon points="39,7 71,25\.5[^>]*stroke="#3B2A00"/)
  assert.match(game, /active:scale-90/)
  const tutorial = html({})
  assert.doesNotMatch(tutorial, /★/)
  assert.doesNotMatch(tutorial, /active:scale-90/)
})

test('keyboard focus shows a ring inside the hexagon (the clip-path would hide an outside ring)', () => {
  assert.match(html({}), /group-focus-visible:opacity-100/)
})

test('shuffle: outer cells animate when the shuffle count changes, the centre never does', () => {
  assert.doesNotMatch(html({ enhanced: true, shuffleKey: 0, reducedMotion: false }), /hive-shuffle/)
  const h = html({ enhanced: true, shuffleKey: 1, reducedMotion: false })
  assert.equal((h.match(/hive-shuffle/g) || []).length, 6)
  assert.match(h, /animation-delay:0ms/)
  const centre = h.match(/<span[^>]*><button[^>]*data-centre="true"/)[0]
  assert.doesNotMatch(centre, /hive-shuffle/)
})

test('reduced motion: no shuffle animation, and the stylesheet also switches it off', () => {
  assert.doesNotMatch(html({ enhanced: true, shuffleKey: 3, reducedMotion: true }), /hive-shuffle/)
  assert.doesNotMatch(html({ shuffleKey: 3, reducedMotion: false }), /hive-shuffle/) // tutorial look never animates
  const css = read('src/index.css')
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.hive-shuffle \{ animation: none; \}/)
  assert.equal(M.prefersReducedMotion(), false) // no window on the server
})

test('the tutorial and the real game both draw their hive through HiveBoard and neither keeps its own hexagons', () => {
  const tutorial = read('src/components/tutorial/TutorialPlayer.jsx')
  const game = read('src/components/puzzles/word/WordHivePuzzle.jsx')
  assert.match(tutorial, /import SharedHiveBoard from '\.\.\/puzzles\/word\/HiveBoard\.jsx'/)
  assert.match(tutorial, /<SharedHiveBoard /)
  assert.match(game, /import HiveBoard, \{[^}]*\} from '\.\/HiveBoard\.jsx'/)
  assert.match(game, /<HiveBoard /)
  for (const src of [tutorial, game]) assert.doesNotMatch(src, /polygon\(50% 0%/)
  assert.match(read('src/components/puzzles/word/HiveBoard.jsx'), /polygon\(50% 0%/)
})

test('the game still maps outer letters and the centre to the right cells', () => {
  const g = read('src/components/puzzles/word/WordHivePuzzle.jsx')
  assert.match(g, /HIVE_OUTER_SLOTS/)
  assert.deepEqual(M.HIVE_OUTER_SLOTS, [0, 1, 2, 4, 5, 6])
  assert.equal(M.HIVE_CENTRE, 3)
  assert.equal(M.HIVE_ROWS.flat().length, 7)
})
