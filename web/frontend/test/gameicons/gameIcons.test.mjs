// Every game the site lists (home tiles, the classic registry, every /play game) has its own mini-board picture, so a new
// game cannot ship with the generic fallback. Game types are read from the page sources, so games added later are covered.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup as render } from 'react-dom/server'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const read = (rel) => fs.readFileSync(path.resolve(root, rel), 'utf8')
const catalog = JSON.parse(fs.readFileSync(path.resolve(root, '..', 'shared', 'playCatalog.json'), 'utf8'))

const typesIn = (src) => [...src.matchAll(/\{\s*type:\s*'([^']+)'/g)].map((m) => m[1])
const homeTypes = [...typesIn(read('src/pages/HomePage.jsx')), ...typesIn(read('src/components/puzzles/classic/classicRegistry.jsx'))]
const playTypes = catalog.games.map((g) => g.slug)
const allTypes = [...new Set([...homeTypes, ...playTypes])]

let server, mod, typeMap
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
  mod = await server.ssrLoadModule('/src/components/gameIcons/GameIcon.jsx')
  typeMap = (await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')).typeMap
})
after(async () => { await server?.close() })

const draw = (props) => render(React.createElement(mod.default, props))

test('the source scan finds every listed game', () => {
  assert.ok(homeTypes.length >= 75, `only ${homeTypes.length} home types found`)
  for (const t of ['sudoku', 'colorshapematching', 'find_object', 'waldopuzzle', 'imagematch', 'tilemerge', 'geography_cities']) {
    assert.ok(homeTypes.includes(t), t)
  }
})

test('every home-page and /play game has its own picture (no fallback)', () => {
  const missing = allTypes.filter((t) => !mod.hasGameIcon(t))
  assert.deepEqual(missing, [], `games without a picture: ${missing.join(', ')}`)
  for (const t of allTypes) assert.match(draw({ type: t }), /^<svg[^>]*data-game-icon=/, t)
})

test('every game page reachable through the renderer aliases resolves to a picture', () => {
  const missing = Object.keys(typeMap).filter((t) => !mod.hasGameIcon(t))
  assert.deepEqual(missing, [], `aliases without a picture: ${missing.join(', ')}`)
})

test('pictures are distinct: no two games draw the same board', () => {
  const seen = new Map()
  for (const t of allTypes) {
    const key = mod.gameIconKey(t)
    const svg = draw({ type: t, accent: '#000000' }).replace(/data-game-icon="[^"]*"/, '')
    assert.ok(!seen.has(svg) || seen.get(svg) === key, `${t} looks the same as ${seen.get(svg)}`)
    seen.set(svg, key)
  }
})

test('accent colour: the tile colour is used when given, the game default otherwise', () => {
  assert.match(draw({ type: 'sudoku', accent: '#123456' }), /#123456/)
  assert.match(draw({ type: 'sudoku' }), new RegExp(mod.GAME_ACCENTS.sudoku))
  for (const t of allTypes) assert.ok(mod.GAME_ACCENTS[mod.gameIconKey(t)], `${t}: no default accent`)
})

test('accessibility: decorative by default, labelled when standing alone', () => {
  const plain = draw({ type: 'sudoku' })
  assert.match(plain, /aria-hidden="true"/)
  assert.doesNotMatch(plain, /role="img"/)
  const labelled = draw({ type: 'sudoku', label: 'Sudoku' })
  assert.match(labelled, /role="img"/)
  assert.match(labelled, /aria-label="Sudoku"/)
  assert.doesNotMatch(labelled, /aria-hidden/)
})

test('unknown types fall back to the given lucide icon, not an empty box', () => {
  const Fallback = (p) => React.createElement('i', { 'data-fallback': 'yes', ...p })
  const out = draw({ type: 'brandnewgame', fallback: Fallback, label: 'Brand New' })
  assert.match(out, /data-fallback="yes"/)
  assert.match(out, /aria-label="Brand New"/)
  assert.equal(mod.hasGameIcon('brandnewgame'), false)
  assert.match(draw({ type: 'brandnewgame' }), /<svg/, 'default fallback is the lucide puzzle piece')
})
