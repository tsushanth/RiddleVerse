import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { startsNextRoundOnAnswer } from '../../src/utils/playRound.js'

const here = dirname(fileURLToPath(import.meta.url))
const classicDir = join(here, '../../src/components/puzzles/classic')
const PLAY_GAMES = JSON.parse(readFileSync(join(here, '../../../shared/playCatalog.json'), 'utf8')).games
const PUZZLE_FILE = {
  tilemerge: 'TileMergePuzzle.jsx', slidetiles: 'SlideTilesPuzzle.jsx', lightflip: 'LightFlipPuzzle.jsx',
  safesweep: 'SafeSweepPuzzle.jsx', disctower: 'DiscTowerPuzzle.jsx', flowpuzzle: 'FlowPuzzle.jsx',
}

test('classic games start the next round when the result dialog is continued', () => {
  const classic = PLAY_GAMES.filter((g) => g.category === 'classic')
  assert.deepEqual(classic.map((g) => g.slug).sort(), Object.keys(PUZZLE_FILE).sort())
  for (const g of classic) assert.equal(startsNextRoundOnAnswer(g), true, g.slug)
})

test('every other game keeps its own flow', () => {
  for (const g of PLAY_GAMES.filter((x) => x.category !== 'classic')) assert.equal(startsNextRoundOnAnswer(g), false, g.slug)
  assert.equal(startsNextRoundOnAnswer(null), false)
  assert.equal(startsNextRoundOnAnswer(undefined), false)
  assert.equal(startsNextRoundOnAnswer({ slug: 'x' }), false)
})

test('the games that advance are exactly the ones that end in the blocking result dialog', () => {
  for (const [slug, file] of Object.entries(PUZZLE_FILE)) {
    const src = readFileSync(join(classicDir, file), 'utf8')
    assert.match(src, /<ResultDialog/, `${slug} should end in ResultDialog`)
    assert.match(src, /onAnswer\(/, `${slug} hands the result to the page through onAnswer`)
  }
})
