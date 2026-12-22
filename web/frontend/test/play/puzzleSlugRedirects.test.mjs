// /puzzle/<name> redirects (utils/puzzleSlugs.js): every puzzle target is a game the app links to or the public catalog
// lists, no target is itself redirected, no game the home page links to is ever redirected away, and every name the
// puzzle page accepts either plays something or redirects (never the "could not be loaded" fallback for lack of rows).
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { PUZZLE_SLUG_REDIRECTS, canonicalPuzzleSlug, puzzleRedirectPath } from '../../src/utils/puzzleSlugs.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const src = (p) => fs.readFileSync(path.resolve(root, 'src', p), 'utf8')
const homeTypes = new Set([...src('pages/HomePage.jsx').matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1]))
const catalog = JSON.parse(fs.readFileSync(path.resolve(root, '..', 'shared', 'playCatalog.json'), 'utf8'))
const catalogSlugs = new Set(catalog.games.map((g) => g.slug))
// App paths a /puzzle name may be sent to (each is a route in App.jsx).
const APP_PATHS = new Set(['/daily'])

// Renderers that only play rows the server sends (PuzzleRenderer's NEEDS_SERVER_DATA).
const SERVER_ONLY = new Set(['trivia', 'qa', 'anagram', 'antonymballoon', 'synonymgrouping', 'letterset', 'wordsnake', 'sentencetransitions', 'uniqueobject'])
// Server-only names that are not home-page tiles but do get puzzles (the live sweep of every /puzzle name, signed in,
// 2026-12-21, loaded each of these). Add a name here only after checking it loads on the live site.
const SERVED_WITHOUT_TILE = new Set(['storypuzzle', 'jumble', 'math', 'oddoneout'])
// Pending: names that still show the fallback because their Android game is being ported to the web under that name.
// Remove each from here when its game ships. (geography_cities and geography_countries shipped: mathgeo/registry.jsx.)
const PENDING_PORT = new Set([])

test('each dead name goes to the closest game or page, query kept', () => {
  const cases = {
    riddle: '/puzzle/riddles', antonym: '/puzzle/antonyms', synonym: '/puzzle/synonyms',
    antonymballoon: '/puzzle/antonyms', antonymBalloon: '/puzzle/antonyms',
    synonymgrouping: '/puzzle/synonyms', synonymGrouping: '/puzzle/synonyms',
    sentenceTransitions: '/puzzle/sentencetransitions',
    multiplechoice: '/puzzle/trivia', qa: '/puzzle/riddles',
    daily: '/daily',
  }
  for (const [from, to] of Object.entries(cases)) assert.equal(puzzleRedirectPath(from), to, from)
  assert.equal(puzzleRedirectPath('multiplechoice', '?difficulty=hard'), '/puzzle/trivia?difficulty=hard')
  assert.equal(puzzleRedirectPath('geography_cities'), null, 'its own map game (home tile)')
  assert.equal(puzzleRedirectPath('geography_countries'), null, 'its own map game (home tile)')
  assert.equal(puzzleRedirectPath('riddles'), null)
  assert.equal(puzzleRedirectPath('imagepuzzle'), null)
  assert.equal(canonicalPuzzleSlug('constructor'), null, 'object prototype keys are not redirects')
})

test('every target is a linked or catalog game or an app page, never redirected again, and no home-page game is redirected', () => {
  for (const [from, to] of Object.entries(PUZZLE_SLUG_REDIRECTS)) {
    if (to.startsWith('/')) {
      assert.ok(APP_PATHS.has(to), `${from} -> ${to}: not a known app page`)
      assert.match(src('App.jsx'), new RegExp(`<Route path="${to}"`), `${to} is not routed`)
    } else {
      assert.ok(homeTypes.has(to) || catalogSlugs.has(to), `${from} -> ${to}: target is not a home-page or catalog game`)
      assert.equal(canonicalPuzzleSlug(to), null, `${to} is redirected again`)
    }
    assert.ok(!homeTypes.has(from), `${from} is linked from the home page and must not be redirected`)
  }
})

test('the /puzzle/:type route goes through the redirect', () => {
  const app = src('App.jsx')
  assert.match(app, /puzzleRedirectPath\(type, search\)/)
  assert.match(app, /<Route path="\/puzzle\/:type" element=\{\s*<ProtectedRoute>\s*<PuzzleRoute \/>/)
})

let server, R
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
  R = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
})
after(async () => { await server?.close() })

test('every name the puzzle page accepts plays something or redirects', () => {
  const names = new Set([...Object.keys(R.typeMap), ...homeTypes])
  const dead = []
  for (const name of names) {
    if (canonicalPuzzleSlug(name)) continue
    const renderer = R.typeMap[name]
    // A browser-generated game always has something to play; a server-only one needs rows under this name.
    if (renderer && SERVER_ONLY.has(renderer) && !homeTypes.has(name) && !SERVED_WITHOUT_TILE.has(name) && !PENDING_PORT.has(name)) dead.push(`${name} -> ${renderer}`)
  }
  assert.deepEqual(dead, [], 'server-only names with no stored rows and no redirect')
})
