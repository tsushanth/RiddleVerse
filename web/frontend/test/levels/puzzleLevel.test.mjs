// The shared level reader: the page's number 1..5, a numeric string, or a server label, all land on the same level.
import test from 'node:test'
import assert from 'node:assert/strict'
import { levelIndex, levelKey } from '../../src/utils/puzzleLevel.js'

test('numbers, numeric strings and labels map to Easy..Master', () => {
  const forms = [[1, '1', 'easy', 'Easy'], [2, '2', 'medium', 'Medium'], [3, '3', 'hard', 'HARD'], [4, '4', 'expert', 'Expert'], [5, '5', 'master', ' Master ']]
  forms.forEach((group, i) => group.forEach((d) => assert.equal(levelIndex(d), i, String(d))))
  assert.deepEqual([1, 2, 3, 4, 5].map(levelKey), ['easy', 'medium', 'hard', 'expert', 'master'])
})

test('anything unreadable is Medium; out-of-range numbers clamp', () => {
  for (const junk of [undefined, null, '', 'nope', NaN, {}]) assert.equal(levelKey(junk), 'medium')
  assert.equal(levelKey(0), 'easy')
  assert.equal(levelKey(9), 'master')
})
