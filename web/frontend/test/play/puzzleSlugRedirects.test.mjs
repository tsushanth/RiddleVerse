// /puzzle/<old name> redirects (utils/puzzleSlugs.js): every target is a game the app links to or the public catalog
// lists, no target is itself redirected, and no game the home page links to is ever redirected away.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUZZLE_SLUG_REDIRECTS, canonicalPuzzleSlug } from '../../src/utils/puzzleSlugs.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = (p) => fs.readFileSync(path.resolve(here, '..', '..', 'src', p), 'utf8')
const homeTypes = new Set([...src('pages/HomePage.jsx').matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1]))
const catalog = JSON.parse(fs.readFileSync(path.resolve(here, '..', '..', '..', 'shared', 'playCatalog.json'), 'utf8'))
const catalogSlugs = new Set(catalog.games.map((g) => g.slug))

test('the riddle, antonym and synonym pages go to the games that have their puzzles', () => {
  assert.equal(canonicalPuzzleSlug('riddle'), 'riddles')
  assert.equal(canonicalPuzzleSlug('antonym'), 'antonyms')
  assert.equal(canonicalPuzzleSlug('synonym'), 'synonyms')
  assert.equal(canonicalPuzzleSlug('riddles'), null)
  assert.equal(canonicalPuzzleSlug('imagepuzzle'), null)
  assert.equal(canonicalPuzzleSlug('constructor'), null, 'object prototype keys are not redirects')
})

test('every target is a linked or catalog game, never redirected again, and no home-page game is redirected', () => {
  for (const [from, to] of Object.entries(PUZZLE_SLUG_REDIRECTS)) {
    assert.ok(homeTypes.has(to) || catalogSlugs.has(to), `${from} -> ${to}: target is not a home-page or catalog game`)
    assert.equal(canonicalPuzzleSlug(to), null, `${to} is redirected again`)
    assert.ok(!homeTypes.has(from), `${from} is linked from the home page and must not be redirected`)
  }
})

test('the /puzzle/:type route goes through the redirect', () => {
  const app = src('App.jsx')
  assert.match(app, /canonicalPuzzleSlug\(type\)/)
  assert.match(app, /<Route path="\/puzzle\/:type" element=\{\s*<ProtectedRoute>\s*<PuzzleRoute \/>/)
})
