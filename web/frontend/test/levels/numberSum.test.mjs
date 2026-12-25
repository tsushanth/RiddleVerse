// Number Sum: each level 1..5 deals a different board (it used to deal the medium one at every level).
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateNumberSum, NUMBER_SUM_LEVELS } from '../../src/components/puzzles/numberSumLogic.js'
import { seeded } from './seeded.mjs'

test('each level produces different parameters, harder than the one before', () => {
  const seen = [1, 2, 3, 4, 5].map((level) => {
    const p = generateNumberSum(level, seeded(level))
    const q = JSON.parse(p.question)
    const picked = JSON.parse(p.answer)
    const cfg = NUMBER_SUM_LEVELS[level - 1]
    assert.equal(q.numbers.length, cfg.count, `level ${level} count`)
    assert.equal(picked.length, cfg.pick, `level ${level} pick`)
    assert.equal(picked.reduce((a, b) => a + b, 0), q.target, `level ${level} target`)
    assert.ok(q.numbers.every((n) => n >= 1 && n <= cfg.max), `level ${level} range`)
    assert.equal(p.timer, cfg.timer)
    return `${cfg.count}/${cfg.max}/${cfg.pick}`
  })
  assert.equal(new Set(seen).size, 5)
  for (let i = 1; i < 5; i++) {
    const [a, b] = [NUMBER_SUM_LEVELS[i - 1], NUMBER_SUM_LEVELS[i]]
    assert.ok(b.count > a.count && b.max > a.max && b.pick >= a.pick, `${b.name} harder than ${a.name}`)
  }
})

test('the page number and the server label give the same level', () => {
  for (const [n, label] of [[1, 'easy'], [3, 'Hard'], [5, 'master']]) {
    const a = JSON.parse(generateNumberSum(n, seeded(7)).question)
    const b = JSON.parse(generateNumberSum(label, seeded(7)).question)
    assert.deepEqual(a, b)
  }
})
