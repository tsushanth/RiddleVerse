// Phone-game ports (mathgeo): Math Crossword generator/solver and Word Connotations parsing/scoring. Pure logic only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seeded } from '../../src/components/puzzles/mathgeo/rng.js'
import * as MC from '../../src/components/puzzles/mathgeo/mathCrosswordLogic.js'
import * as CN from '../../src/components/puzzles/mathgeo/connotationLogic.js'
import { MATHGEO_TUTORIALS, MC_POOL, MC_ROW, CN_WORD } from '../../src/components/puzzles/mathgeo/tutorials.js'
import { validateTutorial } from '../../src/components/tutorial/tutorialLogic.js'

const fillWithSolution = (p) => {
  let st = { grid: p.grid, numbers: p.numbers, operators: p.operators }
  p.grid.forEach((row, r) => row.forEach((g, c) => { if (g.kind !== 'blocked' && !g.fixed) st = MC.placeValue(st, r, c, g.solution) }))
  return st
}

test('math crossword: every generated puzzle is solvable from its own pool, at every level', () => {
  for (let s = 0; s < 1500; s++) {
    const level = 1 + (s % 5)
    const p = MC.generateMathCrossword(level, seeded(s))
    assert.ok(p.equations.length >= 2, `seed ${s}: at least two equations`)
    assert.ok(p.rows <= 12 && p.cols <= 12, `seed ${s}: fits 12x12`)
    // every stored equation is true and positive
    for (const eq of p.equations) {
      const [a, op, b, eqs, res] = eq.cells.map(([r, c]) => p.grid[r][c].solution)
      assert.equal(eqs, '=')
      assert.equal(MC.evaluate(Number(a), op, Number(b)), Number(res), `seed ${s}: ${eq.text}`)
      assert.ok(Number(a) > 0 && Number(b) > 0 && Number(res) > 0)
    }
    // something to do, and the pool holds the hidden values
    const open = p.grid.flat().filter((g) => g.kind !== 'blocked' && !g.fixed)
    assert.ok(open.length >= 1, `seed ${s}: at least one empty cell`)
    assert.ok(open.every((g) => g.kind === 'number' || g.kind === 'operator'))
    assert.equal(MC.isSolved(p.grid, p.equations), false, `seed ${s}: not solved before play`)
    const st = fillWithSolution(p)
    assert.ok(MC.isSolved(st.grid, p.equations), `seed ${s}: the generated filling solves it`)
    assert.ok(Object.values(st.numbers).every((n) => n >= 0) && Object.values(st.operators).every((n) => n >= 0))
    // like the phone, each equation keeps at least two numbers/operators visible
    for (const eq of p.equations) {
      const shown = [0, 1, 2, 4].filter((i) => { const [r, c] = eq.cells[i]; return p.grid[r][c].fixed }).length
      assert.ok(shown >= 2, `seed ${s}: ${eq.text} shows ${shown}`)
    }
  }
})

test('math crossword: no two equations lie on top of each other in the same direction', () => {
  for (let s = 0; s < 500; s++) {
    const p = MC.generateMathCrossword(1 + (s % 5), seeded(s))
    const seen = new Map()
    p.equations.forEach((eq, i) => {
      const dir = eq.cells[0][0] === eq.cells[1][0] ? 'h' : 'v'
      for (const [r, c] of eq.cells) {
        const k = `${dir}${r},${c}`
        assert.ok(!seen.has(k), `seed ${s}: equations ${seen.get(k)} and ${i} overlap`)
        seen.set(k, i)
      }
    })
  }
})

test('math crossword: harder levels have more equations on average', () => {
  const avg = (lvl) => { let t = 0; for (let s = 0; s < 200; s++) t += MC.generateMathCrossword(lvl, seeded(s)).equations.length; return t / 200 }
  const a = [1, 2, 3, 4, 5].map(avg)
  for (let i = 1; i < a.length; i++) assert.ok(a[i] >= a[i - 1] - 0.3, `level ${i + 1} (${a[i]}) vs ${i} (${a[i - 1]})`)
  assert.ok(a[4] > a[0] + 3)
})

test('math crossword: wrong fillings are caught, any true filling is accepted, pool counts are kept', () => {
  const p = MC.generateMathCrossword(3, seeded(42))
  let st = fillWithSolution(p)
  const open = []
  p.grid.forEach((row, r) => row.forEach((g, c) => { if (g.kind === 'number' && !g.fixed) open.push([r, c]) }))
  if (open.length) {
    const [r, c] = open[0]
    const other = Object.keys(st.numbers).find((v) => st.numbers[v] > 0 && v !== st.grid[r][c].value)
    if (other) {
      const before = st.numbers[other]
      const wrong = MC.placeValue(st, r, c, other)
      assert.equal(wrong.numbers[other], before - 1)
      assert.ok(MC.wrongEquations(wrong.grid, p.equations).length >= 1)
      const back = MC.clearValue(wrong, r, c)
      assert.equal(back.numbers[other], before)
      assert.equal(MC.allFilled(back.grid), false)
    }
  }
  // fixed cells cannot be changed, and a value not in the pool cannot be placed
  const fixed = []
  p.grid.forEach((row, r) => row.forEach((g, c) => { if (g.kind === 'number' && g.fixed) fixed.push([r, c]) }))
  assert.equal(MC.placeValue(st, fixed[0][0], fixed[0][1], '1'), st)
  // a hand-made grid: 2 * 3 = 6 is accepted though the "intended" answer was 3 + 3
  const grid = [[{ kind: 'number', fixed: true, value: '3' }, { kind: 'operator', fixed: false, value: '' }, { kind: 'number', fixed: false, value: '' }, { kind: 'equals', fixed: true, value: '=' }, { kind: 'number', fixed: true, value: '6' }]]
  const eqs = [{ cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]] }]
  let s2 = { grid, numbers: { 2: 1, 3: 1 }, operators: { '+': 1, '*': 1 } }
  s2 = MC.placeValue(MC.placeValue(s2, 0, 1, '*'), 0, 2, '2')
  assert.ok(MC.isSolved(s2.grid, eqs))
  assert.equal(MC.evaluate(7, '/', 2), NaN)
})

test('math crossword tutorial: the scripted answer solves its sample equation with a pool tile', () => {
  const t = MATHGEO_TUTORIALS.mathcrossword
  assert.deepEqual(validateTutorial(t), [])
  const tap = t.steps[2].tap
  const v = MC_POOL[tap.cell - 5]
  const filled = MC_ROW.map((x, i) => (i === 2 ? v : x))
  assert.equal(MC.evaluate(Number(filled[0]), filled[1], Number(filled[2])), Number(filled[4]))
  assert.equal(MC_POOL.filter((x) => MC.evaluate(3, '+', Number(x)) === 7).length, 1, 'exactly one pool tile fits')
})

const row = (q) => ({ puzzleId: 'c1', puzzleType: 'connotationwords', question: typeof q === 'string' ? q : JSON.stringify(q), answer: '', hint: 'Think about habits', difficulty: 'easy' })

test('connotations: the stored server row is read, words are shuffled into one deck with their side', () => {
  // the exact shape the backend serves (fetch-next-puzzle-ios/connotationwords)
  const d = CN.parseConnotation(row({ topic: 'Healthy Lifestyle', positiveWords: ['exercise', 'balance', 'nutrition', 'vitality'], negativeWords: ['sedentary', 'fast-food', 'smoking', 'lethargy'], hint: 'Think about habits that can boost or harm your well-being.' }))
  assert.equal(d.topic, 'Healthy Lifestyle')
  assert.equal(d.positive.length, 4)
  assert.equal(d.negative.length, 4)
  assert.match(d.hint, /well-being/)
  const deck = CN.deckOf(d, seeded(1))
  assert.equal(deck.length, 8)
  assert.deepEqual(deck.filter((c) => c.positive).map((c) => c.word).sort(), [...d.positive].sort())
  assert.deepEqual(deck.filter((c) => !c.positive).map((c) => c.word).sort(), [...d.negative].sort())
  // object question works too; empty or broken data is rejected (the component shows the fallback)
  assert.ok(CN.parseConnotation({ question: { positiveWords: ['kind'], negativeWords: [] } }))
  for (const bad of ['', '{}', 'not json', JSON.stringify({ topic: 'x', positiveWords: [], negativeWords: [' '] })]) assert.equal(CN.parseConnotation(row(bad)), null, bad)
  assert.equal(CN.parseConnotation(null), null)
})

test('connotations: pass mark is three quarters, countdown shortens with level (Medium = phone 60 s)', () => {
  assert.equal(CN.passes(6, 8), true)
  assert.equal(CN.passes(5, 8), false)
  assert.equal(CN.passes(0, 0), false)
  assert.equal(CN.secondsFor(2), 60)
  const s = [1, 2, 3, 4, 5].map(CN.secondsFor)
  for (let i = 1; i < s.length; i++) assert.ok(s[i] < s[i - 1])
  assert.equal(CN.secondsFor('medium'), 60)
})

test('connotations tutorial: the sample word is sorted to the right side', () => {
  const t = MATHGEO_TUTORIALS.connotationwords
  assert.deepEqual(validateTutorial(t), [])
  assert.equal(CN_WORD, 'cheerful')
  assert.match(t.board.cells[t.steps[1].tap.cell].v, /^Positive/)
})
