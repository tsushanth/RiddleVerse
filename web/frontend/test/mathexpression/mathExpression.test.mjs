// Math Expression ("Solve it"): browser generator, stored-row check, answer check, and the page's choice between them.
// Sampled 2026-12-22: /api/puzzles/daily?types=mathexpression returns [] at easy..master and /fetch-next-puzzle-ios says
// "No puzzles available for this type", so the page handed the component its empty placeholder and the card was blank.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluateExpression, generateMathExpression, playableMathExpression, normalizeMathExpression, hasStoredData,
  parseNumberAnswer, answersMatch, expressionTier, EXPRESSION_TIMERS,
} from '../../src/components/puzzles/mathExpressionData.js'

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) }

// Independent of the module's parser: translate the shown symbols to JavaScript and let the JS engine evaluate it.
function jsValue(text) {
  const js = text.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/²/g, '**2')
  assert.match(js, /^[\d\s+\-*/().]+$/, `unexpected symbol in ${text}`)
  return Function(`"use strict"; return (${js})`)()
}

const PLACEHOLDER = { puzzleId: 'local-mathexpression-1766400000000', puzzleType: 'mathexpression', question: '', answer: '', hint: '', options: [], timer: '1:30', difficulty: 1 }
const LEVELS = [1, 2, 3, 4, 5]

test('the live placeholder is not playable and has no stored data', () => {
  assert.equal(normalizeMathExpression(PLACEHOLDER), null)
  assert.equal(hasStoredData(PLACEHOLDER), false)
})

test('20 generated puzzles per level: expression shown, answer equals an independent evaluation, whole and >= 0', () => {
  for (const level of LEVELS) {
    const rng = lcg(1000 + level)
    const seen = new Set()
    for (let i = 0; i < 20; i++) {
      const p = playableMathExpression(PLACEHOLDER, level, { rng, now: 1 })
      assert.equal(p.puzzleType, 'mathexpression')
      assert.ok(typeof p.question === 'string' && p.question.length >= 5, `level ${level}: empty expression`)
      const want = jsValue(p.question)
      assert.equal(p.answer, String(want), `level ${level}: ${p.question} = ${want}, stored ${p.answer}`)
      assert.ok(Number.isInteger(want) && want >= 0, `level ${level}: ${p.question} = ${want}`)
      assert.equal(answersMatch(String(want), p.answer), true)
      assert.equal(answersMatch(`${want}.0`, p.answer), true)
      assert.equal(answersMatch(String(want + 1), p.answer), false)
      assert.equal(p.timer, EXPRESSION_TIMERS[level - 1])
      assert.ok(p.hint)
      seen.add(p.question)
    }
    assert.ok(seen.size >= 15, `level ${level}: only ${seen.size} distinct expressions in 20`)
  }
})

test('levels get harder: brackets from Expert, squares at Master, none at Easy', () => {
  const sample = (level) => Array.from({ length: 200 }, (_, i) => generateMathExpression(level, lcg(i * 7 + level)).expression)
  assert.ok(sample(1).every((e) => !/[()²]/.test(e)))
  assert.ok(sample(2).every((e) => !/[()²]/.test(e)))
  assert.ok(sample(4).every((e) => e.includes('(')))
  assert.ok(sample(5).some((e) => e.includes('²')))
  assert.ok(sample(3).some((e) => e.includes('÷')))
})

test('every step of a generated expression is a whole number (no hidden fractions)', () => {
  for (const level of LEVELS) for (let i = 0; i < 300; i++) {
    const g = generateMathExpression(level, lcg(i + level * 9999))
    const ev = evaluateExpression(g.expression)
    assert.ok(ev && ev.integerSteps, g.expression)
  }
})

test('evaluator: precedence, brackets, powers, symbol variants', () => {
  assert.equal(evaluateExpression('48 ÷ 6 + 7 × 3').value, 29)
  assert.equal(evaluateExpression('(3 + 4) × 6').value, 42)
  assert.equal(evaluateExpression('(2 + 3)² − 4 × 5').value, 5)
  assert.equal(evaluateExpression('2 ^ 3 ^ 2').value, 512)
  assert.equal(evaluateExpression('10 - 4 - 3').value, 3)
  assert.equal(evaluateExpression('12 / 4 * 3').value, 9)
  assert.equal(evaluateExpression('5 x 4 = ?').value, 20)
  assert.equal(evaluateExpression('7 ÷ 2').integerSteps, false)
  for (const bad of ['', '3 +', '(3 + 4', 'what is 3 + 4', '4 ÷ 0', null, {}]) assert.equal(evaluateExpression(bad), null, String(bad))
})

test('number answers: formats accepted and near misses rejected', () => {
  assert.equal(parseNumberAnswer(' 29 '), 29)
  assert.equal(parseNumberAnswer('1,250'), 1250)
  assert.equal(parseNumberAnswer('2,5'), 2.5)
  assert.equal(parseNumberAnswer('−5'), -5)
  assert.equal(parseNumberAnswer('29a'), null)
  assert.equal(answersMatch('29', '29'), true)
  assert.equal(answersMatch('29.00', '29'), true)
  assert.equal(answersMatch('029', '29'), true)
  assert.equal(answersMatch('-29', '29'), false) // fuzzyMatch stripped the minus and said yes
  assert.equal(answersMatch('2.9', '29'), false) // fuzzyMatch stripped the dot and said yes
  assert.equal(answersMatch('1234', '123'), false) // fuzzyMatch's containment rule said yes
  assert.equal(answersMatch('', '29'), false)
  assert.equal(answersMatch('3.33', '3.333'), true)
  assert.equal(answersMatch('3.3', '3.333'), false)
  assert.equal(answersMatch('2.5', '2.5'), true)
  assert.equal(answersMatch('Paris', 'Paris'), null) // not a number: the component falls back to fuzzyMatch
})

test('stored rows: a correct one is played, a wrong or unreadable one is skipped and reported', () => {
  const good = playableMathExpression({ puzzleId: 'r1', question: '48 / 6 + 7 * 3', answer: '29', hint: 'h' }, 3)
  assert.equal(good.puzzleId, 'r1')
  assert.equal(good.question, '48 / 6 + 7 * 3')
  assert.equal(good.answer, '29')
  assert.equal(normalizeMathExpression({ question: JSON.stringify({ expression: '(3 + 4) × 6', answer: 42 }) }).answer, '42')
  assert.equal(normalizeMathExpression({ question: '3 + 4 = ?', answer: '' }).answer, '7')
  const reported = []
  for (const row of [{ puzzleId: 'w', question: '2 + 2', answer: '5' }, { puzzleId: 'u', question: 'What is love?', answer: 'baby' }]) {
    const p = playableMathExpression(row, 1, { rng: lcg(3), onUnreadable: (r) => reported.push(r.puzzleId) })
    assert.equal(p.source, 'browser')
    assert.ok(p.question.length > 0)
  }
  assert.deepEqual(reported, ['w', 'u'])
  let called = false
  playableMathExpression(null, 2, { onUnreadable: () => { called = true } })
  assert.equal(called, false, 'nothing served is not a bad row')
})

test('tier mapping', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 0, 9].map(expressionTier), [0, 1, 2, 3, 4, 0, 4])
  assert.deepEqual(['easy', 'Medium', 'hard', 'expert', 'master', '3', undefined].map(expressionTier), [0, 1, 2, 3, 4, 2, 0])
})
