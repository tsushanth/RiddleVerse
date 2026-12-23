// Image Questions grid overlay: on by default only when a question asks where something is, and drawn on the same thirds
// the generator measured the answers on (shared/imageGrid.mjs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeImageQuestion } from '../../src/components/puzzles/visual/visualLogic.js'
import { containRect } from '../../src/components/puzzles/visual/pictureGeometry.js'
import { GRID_LINES, gridCell } from '../../../shared/imageGrid.mjs'

const row = (questions) => ({ puzzleId: 'p1', question: JSON.stringify({ imageUrl: 'https://x.test/a.jpg', theme: 'Desk', questions }) })
const loc = { id: 1, type: 'location', question: 'Where is the notebook located?', answer: 'Middle Left', options: ['Middle Left', 'Top Right', 'Middle Right', 'Bottom Right'] }
const col = { id: 2, type: 'color', question: 'What color is the notebook?', answer: 'blue', options: ['blue', 'red', 'green', 'pink'] }

test('position questions turn the grid on', () => {
  assert.equal(normalizeImageQuestion(row([loc, col])).hasPositionQuestion, true)
  assert.equal(normalizeImageQuestion(row([col])).hasPositionQuestion, false)
  // older rows without a type still count when the answer is a cell name
  const { type, ...untyped } = loc
  assert.equal(normalizeImageQuestion(row([untyped])).hasPositionQuestion, true)
})

test('the overlay thirds are the answer thirds, also on a letterboxed picture', () => {
  assert.deepEqual(GRID_LINES, [1 / 3, 2 / 3])
  // 1024x1024 picture in a 600x400 box with object-fit: contain -> drawn 400x400 at x=100
  const r = containRect(600, 400, 1024, 1024)
  assert.deepEqual(r, { x: 100, y: 0, w: 400, h: 400 })
  // a point just right of the first drawn line is in the centre column, just left is in the left column
  const lineX = r.x + GRID_LINES[0] * r.w
  const toFrac = (px) => (px - r.x) / r.w
  assert.equal(gridCell(toFrac(lineX + 1), 0.5), 'Middle Center')
  assert.equal(gridCell(toFrac(lineX - 1), 0.5), 'Middle Left')
})
