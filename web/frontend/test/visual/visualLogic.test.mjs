// Picture games (Find Object, Find It, Find Differences, Image Questions, Image Match): rules ported from the Android
// screens, checked against rows exactly as GET /fetch-next-puzzle-ios/<type> served them on 2026-12-21 (storedRows.json).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as V from '../../src/components/puzzles/visual/visualLogic.js'
import { nextVisualPuzzle } from '../../src/components/puzzles/visual/visualSource.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const rows = JSON.parse(fs.readFileSync(path.join(here, 'storedRows.json'), 'utf8'))
const rowsOf = (type) => Object.entries(rows).filter(([k]) => k.startsWith(`${type}:`)).map(([, r]) => r)

test('every stored row of every type is playable', () => {
  for (const type of V.VISUAL_TYPES) {
    const list = rowsOf(type)
    assert.ok(list.length >= 1, `fixture for ${type}`)
    for (const r of list) assert.ok(V.normalizeVisual(type, r), `${type} ${r.puzzleId} playable`)
  }
})

test('scene games are solvable: tapping each target where it is stored finds exactly that target, and all can be found', () => {
  for (const type of ['find_object', 'waldopuzzle', 'find_differences']) {
    for (const r of rowsOf(type)) {
      const m = V.SCENE[type].normalize(r)
      assert.ok(m.imageUrl.startsWith('https://'), 'picture from storage')
      assert.ok(m.timeLimit >= 10)
      const found = []
      for (const t of m.targets) {
        const hit = V.SCENE[type].hit(m, t.x, t.y, found)
        assert.ok(hit, `${type}: ${t.id} found at its own spot`)
        assert.equal(hit.id, t.id, `${type}: the tap finds the target that is there`)
        found.push(hit.id)
      }
      assert.equal(found.length, m.targets.length)
      assert.equal(new Set(found).size, found.length, 'no target found twice')
      for (const t of m.targets) assert.equal(V.SCENE[type].hit(m, t.x, t.y, found), null, 'nothing left once all are found')
    }
  }
})

test('find_object: the phone tolerance and the neighbouring-cell rule', () => {
  const t = { tolerance: 23, size: 'medium', confidence: 'excellent', totalInstances: 1 }
  assert.equal(V.findObjectTolerance(t), 31)
  assert.equal(V.findObjectTolerance({ ...t, size: 'large', confidence: 'fair', totalInstances: 2 }), 34)
  const m = { grid: { rows: 6, cols: 8 }, targets: [{ id: 'a', x: 10, y: 10, tolerance: 5, size: 'small', confidence: 'good', totalInstances: 1, instances: [{ x: 10, y: 10 }] }] }
  assert.equal(V.hitFindObject(m, 90, 90), null, 'far away misses')
  assert.equal(V.hitFindObject(m, 20, 20)?.id, 'a', 'neighbouring cell counts')
  assert.equal(V.hitFindObject(m, 40, 10), null, 'two cells away and outside tolerance misses')
  assert.equal(V.hitFindObject(m, 10, 10, ['a']), null, 'already found')
})

test('waldo: within 8 percent or within 2 grid cells; the nearest target wins', () => {
  const m = { grid: { rows: 6, cols: 8 }, targets: [{ id: '1', x: 10, y: 10 }, { id: '2', x: 30, y: 10 }] }
  assert.equal(V.hitWaldo(m, 26, 10)?.id, '2')
  assert.equal(V.hitWaldo(m, 14, 12)?.id, '1')
  assert.equal(V.hitWaldo(m, 90, 90), null)
  assert.equal(V.hitWaldo(m, 10, 60), null, 'three rows down misses')
})

test('find_differences: stored per half, mapped onto the whole picture like the phone', () => {
  assert.deepEqual(V.toFullImagePercent(60, 10, 'right'), { x: 80, y: 10 })
  assert.deepEqual(V.toFullImagePercent(60, 10, 'left'), { x: 30, y: 10 })
  const m = V.normalizeFindDifferences(rowsOf('find_differences')[0])
  for (const d of m.targets) if (d.side === 'right') assert.ok(d.x >= 50, 'right-side differences sit in the right half')
  const far = m.targets[0]
  assert.equal(V.hitDifference(m, far.x, far.y, []).id, far.id)
})

test('find_differences: generated Medium/Hard rows give each difference its own tap area', () => {
  for (const [difficulty, min] of [['medium', 5], ['hard', 7]]) {
    const row = rows[`find_differences:${difficulty}`]
    assert.ok(row, `fixture for ${difficulty}`)
    const m = V.normalizeFindDifferences(row)
    assert.ok(m.targets.length >= min, `${difficulty} has at least ${min} differences`)
    for (const t of m.targets) {
      assert.ok(t.x > 50 && t.x < 100, 'on the right half')
      assert.equal(V.hitDifference(m, t.x, t.y, [])?.id, t.id, 'a tap on a difference finds that difference')
    }
    // A tap on the matching spot of the left picture finds nothing (the phone only counts taps on the right half).
    assert.equal(V.hitDifference(m, m.targets[0].x - 50, m.targets[0].y, []), null)
  }
})

test('scores are the phone formulas', () => {
  assert.equal(V.scoreFindObject(3, 3, 2, 1), 100 - 4 - 3)
  assert.equal(V.scoreFindObject(0, 3, 50, 0), 0)
  assert.equal(V.scoreDifferences(2, 3, 1, 1), 66 - 5 - 10)
  assert.equal(V.scoreWaldo(1, 1, 0, 0, 25), 102)
  assert.equal(V.scoreImageQuestion(2, 2, 10, 40, 0), 100)
  assert.equal(V.scoreImageQuestion(1, 2, 20, 40, 1), 50 + 10 - 20)
  assert.equal(V.scoreImageMatch(2, 3, 1, 45), 66 - 5 + 4)
  assert.equal(V.imageQuestionPassed(1, 2), true)
  assert.equal(V.imageQuestionPassed(1, 3), true)
  assert.equal(V.imageQuestionPassed(1, 5), false)
  assert.equal(V.imageMatchPassed(2, 3), false)
  assert.equal(V.imageMatchPassed(3, 3), true)
})

test('image questions: every answer is one of its options; questions are shuffled the same way every time', () => {
  for (const r of rowsOf('imagequestion')) {
    const m = V.normalizeImageQuestion(r)
    for (const q of m.questions) assert.ok(q.options.some((o) => V.sameAnswer(o, q.answer)), q.question)
    assert.deepEqual(V.normalizeImageQuestion(r).questions.map((q) => q.id), m.questions.map((q) => q.id))
  }
})

test('image match: the right answer comes from the row (correctAnswer), is an option, and options are reordered', () => {
  for (const r of rowsOf('imagematch')) {
    const m = V.normalizeImageMatch(r)
    for (const q of m.questions) {
      assert.ok(q.options.includes(q.answer))
      assert.equal(q.options.length, 4)
      assert.ok(q.imageUrl.includes('supabase.co/storage'), 'picture from storage, never an expiring pixabay link')
    }
  }
  const q = (opts) => ({ puzzleId: 'x', question: JSON.stringify({ primaryImage: { url: 'https://a/b.jpg' }, questions: [{ id: 1, question: 'Where?', correctAnswer: 'North America', options: opts }] }) })
  assert.equal(V.normalizeImageMatch(q(['North America', 'Alternative Location 1', 'Alternative Location 2', 'Alternative Location 3'])), null, 'placeholder options are not played')
  assert.ok(V.normalizeImageMatch(q(['North America', 'Asia', 'Europe', 'Africa'])))
  // the answer can also come from the answer JSON, like the phone's fallbacks
  const viaAnswer = { puzzleId: 'y', question: JSON.stringify({ primaryImage: { url: 'https://a/b.jpg' }, questions: [{ id: 1, question: 'Q?', options: ['A', 'B'] }] }), answer: JSON.stringify({ correctAnswers: ['B'] }) }
  assert.equal(V.normalizeImageMatch(viaAnswer).questions[0].answer, 'B')
})

test('unplayable rows are rejected, never shown half-built', () => {
  for (const type of V.VISUAL_TYPES) {
    for (const bad of [null, {}, { question: '' }, { question: '{}' }, { question: 'not json' }, { question: JSON.stringify({ imageUrl: 'PLACEHOLDER' }) }]) {
      assert.equal(V.normalizeVisual(type, bad), null, `${type} ${JSON.stringify(bad)}`)
    }
  }
  const twice = { question: JSON.stringify(JSON.stringify({ imageUrl: 'https://x/y.jpg', hiddenObjects: [{ id: 1, name: 'cat', xPercent: 5, yPercent: 5 }] })) }
  assert.equal(V.normalizeWaldo(twice).targets.length, 1, 'a row encoded twice still reads')
})

test('levels: Easy/Medium/Hard ask for those rows, Expert and Master play the hardest with less time and fewer hints', () => {
  assert.deepEqual(V.serverDifficultiesFor('find_object', 1), ['easy', 'medium', 'hard'])
  assert.deepEqual(V.serverDifficultiesFor('find_object', 2)[0], 'medium')
  assert.deepEqual(V.serverDifficultiesFor('find_object', 3), ['hard', 'medium', 'easy'])
  assert.deepEqual(V.serverDifficultiesFor('waldopuzzle', 5), ['hard', 'medium', 'easy'])
  assert.deepEqual(V.serverDifficultiesFor('imagematch', 4), ['medium', 'easy'])
  assert.deepEqual(V.serverDifficultiesFor('find_differences', 3), ['hard', 'medium', 'easy'])
  assert.deepEqual(V.serverDifficultiesFor('find_differences', 2)[0], 'medium')
  assert.deepEqual([1, 2, 3, 4, 5].map((l) => V.levelSettings(l).maxHints), [3, 3, 3, 1, 0])
  assert.deepEqual([1, 2, 3, 4, 5].map((l) => V.levelSettings(l).timeScale), [1, 1, 1, 0.75, 0.5])
  assert.equal(V.levelOf({ difficulty: 4 }), 4)
  assert.equal(V.levelOf({ difficulty: 'hard' }), 3)
  assert.equal(V.levelOf({ difficulty: 'easy' }), 1)
  assert.equal(V.levelOf({}), 1)
})

test('source: asks the phone endpoint at the level difficulty, skips unplayable rows, falls back to a difficulty that has rows', async () => {
  const calls = []
  const good = rows['find_object:hard']
  const responses = { hard: [{ success: true, puzzleData: { puzzleId: 'bad', question: '{}' } }, { success: true, puzzleData: good }] }
  const fetchImpl = async (url) => {
    calls.push(url)
    const d = new URL(url, 'https://x').searchParams.get('difficulty')
    const body = (responses[d] || []).shift() || { success: false }
    return { ok: true, json: async () => body }
  }
  const p = await nextVisualPuzzle('find_object', 4, fetchImpl)
  assert.equal(p.puzzleId, good.puzzleId)
  assert.equal(p.difficulty, 4, 'the page level travels with the puzzle')
  assert.equal(p.serverDifficulty, 'hard')
  assert.ok(calls.every((u) => u.includes('/fetch-next-puzzle-ios/find_object?difficulty=')))

  const none = async (url) => ({ ok: !url.includes('hard'), status: 404, json: async () => ({ success: false }) })
  assert.equal(await nextVisualPuzzle('waldopuzzle', 3, none), null)
  assert.equal(await nextVisualPuzzle('trivia', 1, fetchImpl), null, 'only picture games')
  const thrower = async () => { throw new Error('offline') }
  assert.equal(await nextVisualPuzzle('imagematch', 1, thrower), null)
})
