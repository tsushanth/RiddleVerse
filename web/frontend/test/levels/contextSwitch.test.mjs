// Context Switch: each level 1..5 plays different parameters (it used to play 4 answers in 0:20 at every level).
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateContextSwitch, CONTEXT_SWITCH_LEVELS, wordBank } from '../../src/components/puzzles/contextSwitchLogic.js'
import { parseTimer } from '../../src/components/puzzles/puzzleUtils.js'
import { seeded } from './seeded.mjs'

test('each level produces different parameters; Expert and Master are harder than Hard', () => {
  const seen = [1, 2, 3, 4, 5].map((level) => {
    const p = generateContextSwitch(level, seeded(level))
    const cfg = CONTEXT_SWITCH_LEVELS[level - 1]
    assert.equal(p.options.length, cfg.options, `level ${level} options`)
    assert.equal(p.timer, cfg.timer)
    return `${p.options.length}/${p.timer}`
  })
  assert.equal(new Set(seen).size, 5)
  const secs = CONTEXT_SWITCH_LEVELS.map((c) => parseTimer(c.timer))
  for (let i = 1; i < 5; i++) {
    const [a, b] = [CONTEXT_SWITCH_LEVELS[i - 1], CONTEXT_SWITCH_LEVELS[i]]
    assert.ok(b.options >= a.options && secs[i] <= secs[i - 1] && (b.options > a.options || secs[i] < secs[i - 1]), `${b.name} harder than ${a.name}`)
  }
  assert.equal(generateContextSwitch('Expert', seeded(1)).options.length, 5)
})

test('one right answer among distinct options, at every level', () => {
  for (let level = 1; level <= 5; level++) {
    for (let seed = 1; seed <= 200; seed++) {
      const p = generateContextSwitch(level, seeded(seed * 17 + level))
      const q = JSON.parse(p.question)
      const entry = wordBank.find((w) => w.word === q.word)
      assert.equal(new Set(p.options).size, p.options.length, 'distinct options')
      assert.equal(p.options.filter((o) => entry.contexts.some((c) => c.meaning === o)).length, 1, 'only one meaning of the word')
      assert.ok(p.options.includes(p.answer))
      assert.ok(entry.contexts.some((c) => c.meaning === p.answer && c.sentence === q.sentence))
    }
  }
})
