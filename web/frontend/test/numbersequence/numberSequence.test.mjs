// Number Sequence ("What comes next?"): the reader for stored rows, the browser generator, and the page's choice between them.
// Sampled 2026-12-21: Supabase `puzzles` has 0 rows of type numbersequence, /api/puzzles/daily returns [] at easy/medium/hard
// and /fetch-next-puzzle-ios/numbersequence says "No puzzles available". The only real puzzle the page received was its own
// empty placeholder (first case below), which drew ", ?" with no numbers. The other shapes are the ones the component read
// before and the ones a generator or import could plausibly store.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeNumberSequence, generateNumberSequence, playableNumberSequence, hasStoredData, sequenceTier, SEQUENCE_TIMERS,
} from '../../src/components/puzzles/numberSequenceData.js'

function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) }

// exactly what PuzzlePage sets when the server has nothing (the live case on puzzleverseai.com)
const PLACEHOLDER = { puzzleId: 'local-numbersequence-1766300000000', puzzleType: 'numbersequence', question: '', answer: '', hint: '', options: [], timer: '1:30', difficulty: 1 }

test('the live placeholder puzzle is not playable and has no stored data', () => {
  assert.equal(normalizeNumberSequence(PLACEHOLDER), null)
  assert.equal(hasStoredData(PLACEHOLDER), false)
  assert.equal(normalizeNumberSequence(null), null)
})

test('reads every row shape to the same sequence and answer', () => {
  const want = { sequence: [2, 4, 6, 8], answer: '10' }
  const shapes = [
    { question: [2, 4, 6, 8], answer: '10' },
    { question: '[2,4,6,8]', answer: 10 },
    { question: '2, 4, 6, 8, ?', answer: '10' },
    { question: '2 4 6 8 _', answer: '10' },
    { question: 'What comes next: 2, 4, 6, 8, ?', answer: '10' },
    { question: '{"sequence":[2,4,6,8]}', answer: '10' },
    { question: JSON.stringify({ sequence: [2, 4, 6, 8, '?'] }), answer: '10' },
    { question: JSON.stringify({ numbers: ['2', '4', '6', '8'], answer: 10 }), answer: '' },
    { question: JSON.stringify({ terms: '2, 4, 6, 8' }), answer: ' 10 ' },
    { question: JSON.stringify({ series: [2, 4, 6, 8], nextNumber: 10 }) },
    { question: JSON.stringify({ values: [{ value: 2 }, { value: 4 }, { value: 6 }, { value: 8 }], correctAnswer: '10' }) },
    { question: JSON.stringify({ puzzle: { sequence: [2, 4, 6, 8], answer: 10 } }) },
    { question: JSON.stringify({ sequence: JSON.stringify([2, 4, 6, 8]) }), answer: '10' },
    // the backend's storeJSONPuzzle wrapper: question = JSON of {question: JSON-of-the-puzzle, answer, hint}
    { question: JSON.stringify({ question: JSON.stringify({ sequence: [2, 4, 6, 8] }), answer: '10', hint: 'add' }), answer: '' },
    // double-encoded
    { question: JSON.stringify(JSON.stringify({ sequence: [2, 4, 6, 8] })), answer: '10' },
    { question: { sequence: [2, 4, 6, 8] }, answer: '10' },
  ]
  for (const row of shapes) assert.deepEqual(normalizeNumberSequence(row), want, JSON.stringify(row))
})

test('negative and decimal terms are kept', () => {
  assert.deepEqual(normalizeNumberSequence({ question: '[5, 2, -1, -4]', answer: '-7' }), { sequence: [5, 2, -1, -4], answer: '-7' })
  assert.deepEqual(normalizeNumberSequence({ question: '0.5, 1, 1.5, ?', answer: '2.0' }), { sequence: [0.5, 1, 1.5], answer: '2' })
})

test('rows that cannot be played honestly are refused, never drawn empty', () => {
  const bad = [
    { question: '[]', answer: '10' },
    { question: '[2, 4]', answer: '6' }, // too short to show a pattern
    { question: '?', answer: '3' },
    { question: '[2, 4, 6, 8]', answer: '' }, // nothing to check against
    { question: '[2, 4, 6, 8]', answer: 'ten' },
    { question: '[2, "?", 6, 8]', answer: '4' }, // a gap in the middle is a different puzzle
    { question: '[2, "abc", 6, 8]', answer: '10' },
    { question: JSON.stringify({ foo: [1, 2, 3] }), answer: '4' },
    { question: JSON.stringify({ numberCount: 6 }), answer: 'completed' }, // the Android tap-in-order game's config
    { question: 'Find the pattern', answer: '4' },
    { question: '{}', answer: '' },
  ]
  for (const row of bad) assert.equal(normalizeNumberSequence(row), null, JSON.stringify(row))
})

// replays a generated sequence's rule to check the stored answer really follows from the shown terms
const diffs = (a) => a.slice(1).map((v, i) => v - a[i])
const same = (a) => a.every((x) => x === a[0])
function follows(sequence, answer, rule) {
  const s = [...sequence, Number(answer)]
  const d = diffs(s)
  const evens = s.filter((_, k) => k % 2 === 0), odds = s.filter((_, k) => k % 2 === 1)
  switch (rule) {
    case 'add': case 'addBig': case 'subtract': return same(d)
    case 'double': return s.slice(1).every((v, i) => v === s[i] * 2)
    case 'triple': return s.slice(1).every((v, i) => v === s[i] * 3)
    case 'growingGap': case 'triangular': return same(diffs(d))
    case 'squares': return same(diffs(diffs(s)))
    case 'cubes': return same(diffs(diffs(diffs(s))))
    case 'fibonacci': return s.slice(2).every((v, i) => v === s[i] + s[i + 1])
    case 'alternate': return same(d.filter((_, i) => i % 2 === 0)) && same(d.filter((_, i) => i % 2 === 1))
    case 'doublePlus': { const c = s[1] - 2 * s[0]; return s.slice(1).every((v, i) => v === s[i] * 2 + c) }
    case 'tripleMinus': { const c = 3 * s[0] - s[1]; return s.slice(1).every((v, i) => v === s[i] * 3 - c) }
    case 'timesThenAdd': { const k = s[2] - s[1]; return s.slice(1).every((v, i) => v === (i % 2 === 0 ? s[i] * 2 : s[i] + k)) }
    case 'interleaved': return same(diffs(evens)) && same(diffs(odds))
    case 'gapDoubles': return d.slice(1).every((v, i) => v === d[i] * 2)
    default: return false
  }
}

test('the generator always gives 5+ whole-number terms and an answer that follows the rule, at every level', () => {
  for (let level = 1; level <= 5; level++) {
    const rng = lcg(1000 + level)
    const rules = new Set()
    for (let i = 0; i < 400; i++) {
      const g = generateNumberSequence(level, rng)
      rules.add(g.rule)
      assert.ok(g.sequence.length >= 5, `level ${level}: ${g.sequence.length} terms`)
      assert.ok(g.sequence.every(Number.isInteger), `level ${level}: ${g.sequence}`)
      assert.match(g.answer, /^-?\d+$/)
      assert.ok(follows(g.sequence, g.answer, g.rule), `level ${level} ${g.rule}: ${g.sequence} -> ${g.answer}`)
      assert.ok(g.hint && !g.hint.includes(g.answer), `the hint never gives the answer away: ${g.hint}`)
      assert.ok(Math.abs(Number(g.answer)) < 100000)
    }
    assert.ok(rules.size >= 3, `level ${level} uses several patterns: ${[...rules]}`)
  }
})

test('levels map Easy..Master (and server labels) to five tiers, harder patterns higher up', () => {
  assert.deepEqual([1, 2, 3, 4, 5, '3', 'easy', 'hard', 'master', undefined].map(sequenceTier), [0, 1, 2, 3, 4, 2, 0, 2, 4, 0])
  const rulesAt = (level) => { const rng = lcg(7); const r = new Set(); for (let i = 0; i < 300; i++) r.add(generateNumberSequence(level, rng).rule); return r }
  assert.ok([...rulesAt(1)].every((r) => ['add', 'subtract', 'double'].includes(r)), 'Easy stays with simple steps')
  assert.ok(!rulesAt(5).has('add'), 'Master has no plain +n series')
})

test('the page always gets a drawable puzzle: readable rows are kept, missing or unreadable ones replaced', () => {
  const rng = lcg(42)
  const reported = []
  const onUnreadable = (row) => reported.push(row.puzzleId)

  const kept = playableNumberSequence({ puzzleId: 'srv-1', puzzleType: 'numbersequence', question: '3, 6, 9, 12, ?', answer: 15, hint: 'h', timer: '1:00' }, 1, { rng, onUnreadable })
  assert.equal(kept.puzzleId, 'srv-1')
  assert.deepEqual(JSON.parse(kept.question), { sequence: [3, 6, 9, 12] })
  assert.equal(kept.answer, '15')
  assert.equal(kept.timer, '1:00')

  for (const row of [null, PLACEHOLDER]) {
    const p = playableNumberSequence(row, 3, { rng, onUnreadable, now: 5 })
    const data = normalizeNumberSequence(p)
    assert.ok(data && data.sequence.length >= 5, 'a generated sequence the component can read')
    assert.equal(p.answer, data.answer, 'the page shows the same answer the component checks')
    assert.equal(p.timer, SEQUENCE_TIMERS[2])
    assert.match(p.puzzleId, /^local-numbersequence-5-/)
  }
  assert.deepEqual(reported, [], 'no data is not a data problem')

  const bad = playableNumberSequence({ puzzleId: 'srv-bad', question: '{"foo":1}', answer: 'x' }, 2, { rng, onUnreadable })
  assert.deepEqual(reported, ['srv-bad'], 'an unreadable row is reported once')
  assert.notEqual(bad.puzzleId, 'srv-bad', 'and skipped for a generated one')
  assert.ok(normalizeNumberSequence(bad))
})

test('the page builds Number Sequence through playableNumberSequence even when the server call throws', async () => {
  const { readFileSync } = await import('node:fs')
  const page = readFileSync(new URL('../../src/pages/PuzzlePage.jsx', import.meta.url), 'utf8')
  const branch = page.slice(page.indexOf("if (type === 'numbersequence') {"))
  assert.match(branch, /^if \(type === 'numbersequence'\) \{\s*const next = await loadNextPuzzle\(\)\.catch\(\(\) => null\)\s*return playableNumberSequence\(next, difficulty/)
  assert.ok(page.indexOf("if (type === 'numbersequence') {") < page.indexOf('const next = await loadNextPuzzle()\n'), 'before the general path, so a throw never reaches onError')
})
