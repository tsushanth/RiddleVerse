// Coverage ledger: every game a player can start on the web (the public play catalog plus every tile on the signed-in home
// list) either has a tutorial or is named in WITHOUT_TUTORIAL below. A new game cannot ship without one of the two, and a
// game that gains a tutorial must leave the list (so the list only ever shrinks).
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { tutorialSlugFor } from '../../src/components/tutorial/tutorialMap.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const catalog = JSON.parse(fs.readFileSync(path.resolve(root, '..', 'shared', 'playCatalog.json'), 'utf8'))

// Games with no tutorial yet (batch 2 onwards). Do not add to this list: write the tutorial instead.
const WITHOUT_TUTORIAL = [
  'wordsnake', 'wordsearch', 'wordprefix', 'antonyms', 'crossword', 'sentencetransitions', 'cryptoword',
  'progressivereveal', 'numbersum', 'mathcomparison', 'mathestimation', 'average',
  'discountprice', 'tipbubble', 'subscription', 'conversion', 'dualcard', 'memorystory', 'memoryretention', 'memorypreviouspair',
  'memorysequencing', 'uniqueobject', 'colortextmatching', 'imagepuzzle', 'colorshapematching', 'triangledotmemory', 'symmetry',
  'letterset',
  'find_object', 'waldopuzzle', 'find_differences', 'imagequestion', 'imagematch', // web picture games: rules shown in the game; tutorials to follow
]

let server, R
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  R = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
})
after(async () => { await server?.close() })

const homeTypes = () => {
  const src = read('src/pages/HomePage.jsx') + read('src/components/puzzles/classic/classicRegistry.jsx')
  return [...new Set([...src.matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1]))]
}

test('every web game has a tutorial or is on the explicit list of games without one', () => {
  const all = [...new Set([...homeTypes(), ...catalog.games.map((g) => g.slug)])].sort()
  assert.ok(all.length >= 63, `found ${all.length} games`)
  const missing = all.filter((t) => !tutorialSlugFor(t, R.typeMap))
  assert.deepEqual(missing.sort(), [...WITHOUT_TUTORIAL].sort(), 'games without a tutorial must match the ledger exactly')
})

test('the ledger only names real games', () => {
  const all = new Set([...homeTypes(), ...catalog.games.map((g) => g.slug)])
  for (const t of WITHOUT_TUTORIAL) assert.ok(all.has(t), `${t} is a game`)
})
