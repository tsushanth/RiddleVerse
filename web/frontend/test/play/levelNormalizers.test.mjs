// The level selector sends 1-5 (Easy..Master) as puzzle.difficulty. Levels 4 and 5 are the hardest tier, as on the page
// (difficultyLabel: 3-5 -> hard). The spatial, word and dual-card games used to send 4 and 5 to medium.
import test from 'node:test'
import assert from 'node:assert/strict'
import { normDifficulty } from '../../src/components/puzzles/spatial/engine/common.js'
import { normalizeDifficulty as wordNorm } from '../../src/components/puzzles/word/lib/prng.js'
import { normalizeDifficulty as dualNorm } from '../../src/components/puzzles/dualCardData.js'
import { normalizeDifficulty as gridNorm } from '../../src/components/puzzles/grid/engine/factory.js'

for (const [name, f] of [['spatial', normDifficulty], ['word', wordNorm], ['dualcard', dualNorm], ['grid', gridNorm]]) {
  test(`${name}: levels 1-5 map to easy, medium, hard, hard, hard`, () => {
    assert.deepEqual([1, 2, 3, 4, 5].map(f), ['easy', 'medium', 'hard', 'hard', 'hard'])
    assert.deepEqual(['1', '2', '3', '4', '5'].map(f), ['easy', 'medium', 'hard', 'hard', 'hard'])
    assert.equal(f('easy'), 'easy')
    assert.equal(f(undefined), 'medium')
  })
}
