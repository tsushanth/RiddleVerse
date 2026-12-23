// Image Questions: no giveaway questions, and position answers on exactly the grid the player's overlay draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { displayName, giveawayReason, positionProblem, positionOf } from '../services/imageQuestionRules.js'
import { GRID_LINES, GRID_BOUNDARY_MARGIN, gridCell, nearGridLine, GRID_CELL_NAMES } from '../../shared/imageGrid.mjs'

test('colour questions that give the answer away are caught', () => {
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the orange?', answer: 'orange', object: 'orange' }), 'colour_word')
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the lime?', answer: 'green', object: 'lime' }), 'colour_word')
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the gold coin?', answer: 'yellow', object: 'gold coin' }), 'colour_word')
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the red pen?', answer: 'red', object: 'pen' }), 'colour_word')
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the banana?', answer: 'yellow', object: 'banana' }), 'intrinsic')
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the apple?', answer: 'red', object: 'apple' }), 'intrinsic')
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the toast?', answer: 'brown', object: 'toast' }), 'intrinsic')
  // A banana drawn blue is a fair question; so is any ordinary object
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the banana?', answer: 'blue', object: 'banana' }), null)
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the notebook?', answer: 'blue', object: 'notebook' }), null)
  assert.equal(giveawayReason({ type: 'color', question: 'What color is the watering can?', answer: 'green', object: 'watering can' }), null)
})

test('counting questions with the number in the text are caught', () => {
  assert.equal(giveawayReason({ type: 'counting', question: 'How many of the 3 pencils are there?', answer: '3', object: 'pencil' }), 'count_in_text')
  assert.equal(giveawayReason({ type: 'counting', question: 'How many pens in the pair?', answer: '2', object: 'pen' }), 'count_in_text')
  assert.equal(giveawayReason({ type: 'counting', question: 'How many pens are in the image?', answer: '2', object: 'pen' }), null)
})

test('display names drop the colour and keep the whole noun', () => {
  assert.equal(displayName('green watering can'), 'watering can')
  assert.equal(displayName('yellow sticky notes'), 'sticky notes')
  assert.equal(displayName('black remote control'), 'remote control')
  assert.equal(displayName('yellow orange'), 'orange') // still dropped by giveawayReason
})

test('position answers use equal thirds, the same lines the overlay draws', () => {
  assert.deepEqual(GRID_LINES, [1 / 3, 2 / 3])
  assert.equal(GRID_CELL_NAMES.length, 9)
  assert.equal(gridCell(0.1, 0.1), 'Top Left')
  assert.equal(gridCell(0.5, 0.5), 'Middle Center')
  assert.equal(gridCell(0.9, 0.9), 'Bottom Right')
  // 0.332 used to be Middle under the old 0.33 cut; on the drawn grid it is the left third
  assert.equal(gridCell(0.332, 0.5), 'Middle Left')
  assert.equal(positionOf([0.0, 0.0, 0.2, 0.2]), 'Top Left')
})

test('objects near a grid line or with a broken box get no position question', () => {
  assert.equal(GRID_BOUNDARY_MARGIN, 0.05)
  assert.equal(positionProblem([0.1, 0.4, 0.4, 0.2]), 'near_line') // centre x 0.30
  assert.equal(positionProblem([0.6, 0.1, 0.1, 0.1]), 'near_line') // centre x 0.65
  assert.equal(positionProblem([0.05, 0.05, 0.1, 0.1]), null)      // centre 0.10, 0.10
  assert.equal(positionProblem([0.4, 0.4, 0.2, 0.2]), null)        // dead centre
  assert.equal(positionProblem([300, 400, 350, 450]), 'bad_bbox')  // pixels, not fractions
  assert.equal(positionProblem(null), 'bad_bbox')
  assert.ok(nearGridLine(1 / 3 + 0.049, 0.5))
  assert.ok(!nearGridLine(1 / 3 + 0.051, 0.5))
})
