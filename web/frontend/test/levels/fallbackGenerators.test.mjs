// The three-tier in-browser generators (Average, Division, Discounts, ...) read the level through tierKey, and rows served
// for a level carry that level, so Expert and Master are not played as Hard or Medium.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tierKey, withChosenLevel } from '../../src/utils/puzzleLevel.js'

const GENERATORS = ['DiscountPricePuzzle', 'SubtractionPuzzle', 'MemorySquaresPuzzle', 'SubscriptionPuzzle', 'PercentagePuzzle', 'AveragePuzzle',
  'ConversionPuzzle', 'DivisionPuzzle', 'MathEstimationPuzzle', 'TipBubblePuzzle', 'MathComparisonPuzzle']

test('tierKey: numbers 1..5 and labels land on easy | medium | hard', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(tierKey), ['easy', 'medium', 'hard', 'hard', 'hard'])
  assert.deepEqual(['easy', 'Medium', 'hard', 'expert', 'Master', '4'].map(tierKey), ['easy', 'medium', 'hard', 'hard', 'hard', 'hard'])
  assert.equal(tierKey(undefined), 'medium')
})

test('every three-tier generator converts its input with tierKey (a number used to fall through to medium)', () => {
  for (const name of GENERATORS) {
    const src = readFileSync(new URL(`../../src/components/puzzles/${name}.jsx`, import.meta.url), 'utf8')
    assert.match(src, /function generatePuzzle\(level = 'medium'\) \{\n  const difficulty = tierKey\(level\)/, name)
    assert.doesNotMatch(src, /function generatePuzzle\(difficulty/, name)
  }
})

test('withChosenLevel stamps the chosen level on served rows, never overrides one', () => {
  assert.deepEqual(withChosenLevel({ puzzleId: 'p', difficulty: 'hard' }, 5), { puzzleId: 'p', difficulty: 'hard', level: 5 })
  assert.deepEqual(withChosenLevel({ puzzleId: 'p', level: 2 }, 5), { puzzleId: 'p', level: 2 })
  assert.equal(withChosenLevel(null, 5), null)
  const page = readFileSync(new URL('../../src/pages/PuzzlePage.jsx', import.meta.url), 'utf8')
  assert.match(page, /return withChosenLevel\(next, difficulty\)/)
})
