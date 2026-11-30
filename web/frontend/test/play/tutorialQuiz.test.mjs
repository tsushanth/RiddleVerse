// Replays the quiz-style tutorials (signed-in app games) on the games' own rules: the scripted answer must be a real
// solution under the same checks the game runs, and the sample facts must be true.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TUTORIALS } from '../../src/components/tutorial/tutorialData.js'
import { boardAt, tapList, validateTutorial } from '../../src/components/tutorial/tutorialLogic.js'
import { isCorrectChoice } from '../../src/components/puzzles/choiceJudge.js'
import { fuzzyMatch } from '../../src/components/puzzles/puzzleUtils.js'
import { newSession, reduce, scoreRun, expectedAnswers, PASS_RATIO } from '../../src/components/puzzles/memorySingleLogic.js'

const QUIZ = ['trivia', 'mathexpression', 'numbersequence', 'anagram', 'synonymgrouping', 'realorai', 'memorysquares', 'memoryprevioussingle', 'percentage', 'division', 'subtraction']
const final = (t) => boardAt(t, t.steps.length - 1, false)
const src = (p) => readFileSync(new URL(`../../src/components/puzzles/${p}`, import.meta.url), 'utf8')

test('every quiz tutorial is valid and every scripted tap is a single, reachable cell', () => {
  for (const slug of QUIZ) {
    const t = TUTORIALS[slug]
    assert.deepEqual(validateTutorial(t), [], slug)
    assert.ok(t.steps.some((s) => tapList(s).length), `${slug}: has at least one sample interaction`)
    assert.ok(t.steps.length >= 3, slug)
  }
})

test('trivia: the sample answer is the one the game judges right, and the fact is NASA-backed', () => {
  const t = TUTORIALS.trivia
  const options = t.board.cells.map((c) => c.v)
  const tap = t.steps.flatMap(tapList)[0]
  assert.equal(isCorrectChoice(options[tap.cell], 'Mars'), true)
  assert.deepEqual(options.filter((o) => isCorrectChoice(o, 'Mars')), ['Mars'], 'exactly one right option')
  assert.equal(final(t).cells[1].tone, 'right')
  // Source for the fact: NASA Science, "Mars is frequently called the Red Planet" (https://science.nasa.gov/mars/facts/).
  assert.match(readFileSync(new URL('../../src/components/tutorial/tutorialData.js', import.meta.url), 'utf8'), /science\.nasa\.gov\/mars\/facts/)
  assert.match(t.board.prompt, /Red Planet/)
})

test('math and sequences: the typed answer is right and the game accepts it', () => {
  const m = TUTORIALS.mathexpression
  assert.equal(m.board.prompt, '(3 + 4) × 6')
  assert.equal((3 + 4) * 6, 42)
  const typed = (t) => tapList(t.steps[1])[0].set[0].v
  assert.equal(typed(m), '42')
  assert.equal(fuzzyMatch(typed(m), '42'), true)
  assert.equal(fuzzyMatch('41', '42'), false)
  const n = TUTORIALS.numbersequence
  const seq = n.board.prompt.match(/\d+/g).map(Number)
  const diffs = seq.slice(1).map((v, i) => v - seq[i])
  assert.ok(diffs.every((d) => d === diffs[0]), 'constant step')
  assert.equal(seq[seq.length - 1] + diffs[0], Number(typed(n)))
  assert.equal(fuzzyMatch(typed(n), String(Number(typed(n)))), true)
  // the placeholders and button labels are the game's own
  assert.match(src('MathExpressionPuzzle.jsx'), /placeholder="Your answer\.\.\."/)
  assert.match(src('NumberSequencePuzzle.jsx'), /placeholder="Enter the next number\.\.\."/)
  for (const t of [m, n]) assert.equal(final(t).cells[1].v, 'Correct!')
})

test('anagram: the tapped tiles spell the word the letters make, using each tile once, and Check accepts it', () => {
  const t = TUTORIALS.anagram
  const list = t.steps.flatMap(tapList).filter((x) => x.cell >= 5 && x.cell <= 9)
  assert.equal(new Set(list.map((x) => x.cell)).size, 5, 'each tile is tapped once')
  const word = list.map((x) => t.board.cells[x.cell].v).join('')
  assert.equal(word, 'CLOCK')
  assert.deepEqual([...word].sort(), t.board.cells.slice(5, 10).map((c) => c.v).sort(), 'same letters as the scrambled tiles')
  assert.equal(fuzzyMatch(word, 'CLOCK'), true)
  const b = final(t)
  assert.equal(b.cells.slice(0, 5).map((c) => c.v).join(''), 'CLOCK')
  assert.ok(b.cells.slice(0, 5).every((c) => c.tone === 'ok'))
  assert.ok(b.cells.slice(5, 10).every((c) => c.v === ''), 'every tile moved up')
})

test('synonyms: each submitted group is exactly one of the answer groups under the game\'s own comparison, and together they use every word', () => {
  const t = TUTORIALS.synonymgrouping
  const answer = [['happy', 'glad', 'cheerful'], ['sad', 'unhappy', 'gloomy']]
  const norm = (g) => g.map((w) => w.toLowerCase().trim()).sort().join('|') // SynonymGroupingPuzzle.normalizeGroup
  const words = t.board.cells.slice(0, 6).map((c) => c.v)
  const used = []
  let current = []
  for (const s of t.steps) {
    for (const x of tapList(s)) {
      if (x.cell < 6) current.push(t.board.cells[x.cell].v)
      else {
        assert.ok(answer.some((g) => norm(g) === norm(current)), `submitted ${current}`)
        assert.equal(current.length, 3, 'the group size the sample announces')
        used.push(...current)
        current = []
      }
    }
  }
  assert.deepEqual(used.sort(), [...words].sort())
  const b = final(t)
  assert.deepEqual(b.cells.slice(0, 6).map((c) => c.tone).sort(), ['g1', 'g1', 'g1', 'g2', 'g2', 'g2'])
  assert.match(src('SynonymGroupingPuzzle.jsx'), /Submit Group \(\{selected\.length\}\/\{wordsPerGroup\}\)/)
})

test('memory squares: the squares chosen from memory equal the shown pattern exactly (the game\'s rule), and the labels are the game\'s', () => {
  const t = TUTORIALS.memorySquares ?? TUTORIALS.memorysquares
  const shown = t.board.cells.map((c, i) => (c.tone === 'lit' ? i : -1)).filter((i) => i >= 0)
  const picked = t.steps.flatMap(tapList).map((x) => x.cell).filter((c) => c < 9)
  assert.deepEqual([...picked].sort((a, b) => a - b), shown, 'exact match, no extras')
  assert.equal(t.board.cells[9].v, 'Check (0/3)')
  assert.equal(shown.length, 3)
  assert.equal(final(t).cells[9].v, 'Perfect match!')
  const code = src('MemorySquaresPuzzle.jsx')
  assert.match(code, /Check \(\{userSelection\.size\}\/\{correctPattern\.size\}\)/)
  assert.match(code, /Perfect match!/)
  assert.match(code, /setTimeout\(\(\) => setPhase\('recall'\), 4000\)/, 'about four seconds')
})

test('n-back: the scripted answers are the right ones for the scripted symbols, played through the game\'s own reducer', () => {
  const t = TUTORIALS.memoryprevioussingle
  // symbols: 0 = circle, 1 = triangle (SYMBOLS in MemoryPreviousSinglePuzzle.jsx)
  assert.match(src('MemoryPreviousSinglePuzzle.jsx'), /0: \{ glyph: '●'/)
  assert.match(src('MemoryPreviousSinglePuzzle.jsx'), /1: \{ glyph: '▲'/)
  const glyphs = [boardAt(t, 0, false).prompt, boardAt(t, 1, false).prompt, boardAt(t, 2, false).prompt]
  const symbols = glyphs.map((g) => (g === '●' ? 0 : 1))
  assert.deepEqual(symbols, [0, 1, 1])
  assert.deepEqual(expectedAnswers(symbols), [0, 1])
  let st = newSession(symbols)
  st = reduce(st, { type: 'firstShown' })
  const taps = t.steps.flatMap(tapList)
  assert.deepEqual(taps.map((x) => t.board.cells[x.cell].v), ['DIFFERENT', 'SAME'])
  for (const x of taps) {
    st = reduce(st, { type: 'answer', value: t.board.cells[x.cell].v === 'SAME' ? 1 : 0 })
    st = reduce(st, { type: 'feedbackDone' })
  }
  assert.equal(st.done, true)
  const r = scoreRun(st.expected, st.answers)
  assert.deepEqual([r.correct, r.total, r.passed], [2, 2, true])
  assert.equal(PASS_RATIO, 0.6, 'the tutorial says 60 percent')
  assert.match(t.steps[t.steps.length - 1].say, /60 percent/)
})

test('percentage, division, subtraction: the sample sum is worked out from its own question, the typed number is right and the game accepts it', () => {
  const typed = (t) => tapList(t.steps[1])[0].set[0].v
  const pct = TUTORIALS.percentage
  const [, p, b] = pct.board.prompt.match(/What is (\d+)% of (\d+)\?/)
  assert.equal((Number(p) / 100) * Number(b), Number(typed(pct)))
  const div = TUTORIALS.division
  const [, dividend, divisor] = div.board.prompt.match(/(\d+) \u00f7 (\d+) = \?/)
  assert.equal(Number(dividend) % Number(divisor), 0, 'comes out even')
  assert.equal(Number(dividend) / Number(divisor), Number(typed(div)))
  const sub = TUTORIALS.subtraction
  const nums = sub.board.prompt.match(/\d+/g).map(Number)
  assert.equal(nums.reduce((a, c) => a - c), Number(typed(sub)))
  for (const t of [pct, div, sub]) {
    assert.equal(fuzzyMatch(typed(t), typed(t)), true)
    assert.equal(fuzzyMatch(String(Number(typed(t)) + 1), typed(t)), false)
    assert.equal(final(t).cells[1].v, 'Correct!')
  }
  for (const f of ['PercentagePuzzle.jsx', 'DivisionPuzzle.jsx', 'SubtractionPuzzle.jsx']) {
    const code = src(f)
    assert.match(code, /placeholder="Your answer\.\.\."/, f)
    assert.match(code, /Answer: \$\{correctAnswer\}/, f)
    assert.ok(!/Lightbulb|Hint/.test(code), `${f} has no hint button, so the tutorial does not mention one`)
  }
})
