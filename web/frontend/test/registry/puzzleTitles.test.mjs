// Every /puzzle/<type> the renderer accepts gets a proper title: never empty, never the raw key. Names follow the phone where
// it has the game, else the web home page; unknown keys are title-cased with glued words split (utils/puzzleTitle.js).
// Loads the live registry through vite's SSR loader, so games added later are covered without editing this test.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { puzzleTitle, knownPuzzleTitle, humanizeType, segment } from '../../src/utils/puzzleTitle.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const catalog = JSON.parse(fs.readFileSync(path.resolve(root, '..', 'shared', 'playCatalog.json'), 'utf8'))

let server, typeMap
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
  typeMap = (await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')).typeMap
})
after(async () => { await server?.close() })

const readable = (key, title) => {
  assert.equal(typeof title, 'string', key)
  assert.ok(title.trim().length > 0, `${key}: empty title`)
  if (!/^[A-Z][a-z]+$/.test(key)) assert.notEqual(title, key, `${key}: raw key shown`) // "Crowns" is already a title
  assert.notEqual(title, key.toLowerCase(), `${key}: raw lowercase key shown`)
  assert.doesNotMatch(title, /[_]/, `${key}: separator left in "${title}"`)
  assert.match(title, /^[A-Z0-9Q]/, `${key}: "${title}" does not start with a capital`)
}

test('every type the renderer accepts, and every catalog game, has a readable title', () => {
  const keys = new Set([...Object.keys(typeMap), ...Object.values(typeMap), ...catalog.games.map((g) => g.slug)])
  assert.ok(keys.size > 100, `only ${keys.size} keys`)
  for (const key of keys) readable(key, puzzleTitle(key))
})

test('phone names where the phone has the game, web names otherwise; aliases and separators find the same entry', () => {
  const expect = {
    antonyms: 'Antonyms', synonyms: 'Synonyms', letterset: 'Letter Search', memorysquares: 'Visual Memory',
    colorshapematching: 'Color Shape Match', memoryStory: 'Story Recall', geography_cities: 'City Geography',
    which_is_real: 'Real or AI', tipBubble: 'Tip Calculation', subscription: 'Best Value', antonymballoon: 'Antonym Balloons',
    sudoku: 'Sudoku', crowns: 'Crowns', riddles: 'Riddles',
  }
  for (const [k, v] of Object.entries(expect)) assert.equal(puzzleTitle(k), v, k)
  assert.equal(puzzleTitle('wordguess', { wordguess: 'Word Guess Plus' }), 'Word Guess Plus', 'a page can supply its own names')
})

test('fallback: title case, split on _ - space and camelCase, glued lowercase words split with the vocabulary', () => {
  assert.equal(humanizeType('colorshapematching'), 'Color Shape Matching')
  assert.equal(humanizeType('memoryPreviousSingle'), 'Memory Previous Single')
  assert.equal(humanizeType('find_object'), 'Find Object')
  assert.equal(humanizeType('number-sequence'), 'Number Sequence')
  assert.equal(humanizeType('realorai'), 'Real Or AI')
  assert.equal(humanizeType('zqxv'), 'Zqxv')
  assert.equal(humanizeType('qwertyzzz'), 'Qwertyzzz', 'an unknown blob is capitalised, not guessed apart')
  assert.equal(humanizeType(''), 'Puzzle')
  assert.equal(humanizeType(undefined), 'Puzzle')
  assert.deepEqual(segment('wordsnake'), ['word', 'snake'])
  assert.equal(puzzleTitle('brandnewgamepuzzle'), 'Brandnewgamepuzzle')
  assert.equal(puzzleTitle('tilesweep'), 'Tile Sweep')
})

test('the puzzle page shows the title in its header, the coin note and the tab', () => {
  const page = fs.readFileSync(path.join(root, 'src/pages/PuzzlePage.jsx'), 'utf8')
  assert.match(page, /const title = puzzleTitle\(type, puzzleTypeNames\)/)
  assert.match(page, /document\.title = `\$\{title\} \| RiddleVerse`/)
  assert.doesNotMatch(page, /puzzleTypeNames\[type\] \|\| type/)
})

test('home tiles show the same name as the page (their own name only when the list has none)', () => {
  const home = fs.readFileSync(path.join(root, 'src/pages/HomePage.jsx'), 'utf8')
  assert.match(home, /\{knownPuzzleTitle\(puzzle\.type\) \|\| puzzle\.name\}/)
  assert.equal(knownPuzzleTitle('memoryprevioussingle'), 'Memory Match')
  assert.equal(knownPuzzleTitle('brandnewgame'), null)
})
