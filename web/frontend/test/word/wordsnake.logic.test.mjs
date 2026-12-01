// Word Snake: the "show the words" preference, the Easy layout, selection gestures and hints (pure logic, no DOM).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as L from '../../src/components/puzzles/wordSnakeLogic.js'
import { EASY_REAL, MEDIUM_REAL } from './wordsnakeFixtures.mjs'

// Real Easy words from the production puzzles table (4-6 letters), used to build many Easy puzzles.
const POOL = 'ARRIVE,ASIAN,ASSET,ASSURE,BALLOT,BARREL,BOOK,CELTIC,CENTER,CENTRE,CIRCLE,COLLAR,CORNER,DOOR,EARNED,ENSURE,ENTER,GREEN,HEART,INNER,INTEND,LOADED,LOOSE,MATTER,MOMENT,PORTER,RABBIT,REPEAT,REVEAL,RISING,SALARY,SCENIC,SCORES,SEALED,SPIRIT,START,STATE,STATED,STILL,STRICT,TAIWAN,TARIFF,TASTE,TITLE,TITLED,TOTAL,TRIVIA,TROOPS,TURTLE,VISION,YELLOW'.split(',')

const fakeStorage = (initial = {}) => {
  const m = new Map(Object.entries(initial))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, _m: m }
}
const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }

function easyPuzzle(i, n = 5, size = 6) {
  const rand = L.rngFor('pool-' + i)
  const picks = new Set()
  while (picks.size < n) picks.add(POOL[Math.floor(rand() * POOL.length)])
  const words = [...picks].map((word) => ({ word, clue: `clue for ${word}`, path: [] }))
  const grid = Array.from({ length: size }, () => Array(size).fill('A'))
  return { puzzleId: `easy-${i}`, difficulty: 'easy', question: JSON.stringify({ grid, words, gridSize: size }) }
}

// ---------------------------------------------------------------- mode preference

test('difficultyKey reads the stored label or a level number, and falls back to medium', () => {
  assert.equal(L.difficultyKey({ difficulty: 'easy' }), 'easy')
  assert.equal(L.difficultyKey({ difficulty: 'HARD' }), 'hard')
  assert.equal(L.difficultyKey({ difficulty: 1 }), 'easy')
  assert.equal(L.difficultyKey({ difficulty: 3 }), 'hard')
  assert.equal(L.difficultyKey({}), 'medium')
  assert.equal(L.difficultyKey(null), 'medium')
})

test('default mode: words shown on Easy, clues only on Medium and Hard', () => {
  assert.equal(L.defaultMode('easy'), L.MODE_SHOW)
  assert.equal(L.defaultMode('medium'), L.MODE_CLUES)
  assert.equal(L.defaultMode('hard'), L.MODE_CLUES)
  assert.equal(L.resolveMode('easy', fakeStorage()), 'show')
  assert.equal(L.resolveMode('medium', fakeStorage()), 'clues')
})

test('a saved preference overrides the default in both directions', () => {
  assert.equal(L.resolveMode('easy', fakeStorage({ [L.MODE_STORAGE_KEY]: 'clues' })), 'clues')
  assert.equal(L.resolveMode('hard', fakeStorage({ [L.MODE_STORAGE_KEY]: 'show' })), 'show')
})

test('corrupt, missing or unavailable storage falls back to the default and never throws', () => {
  for (const bad of ['', 'yes', 'SHOW', '1', '{"a":1}', 'null', 'undefined']) {
    assert.equal(L.readSavedMode(fakeStorage({ [L.MODE_STORAGE_KEY]: bad })), null, `value ${JSON.stringify(bad)}`)
    assert.equal(L.resolveMode('easy', fakeStorage({ [L.MODE_STORAGE_KEY]: bad })), 'show')
    assert.equal(L.resolveMode('medium', fakeStorage({ [L.MODE_STORAGE_KEY]: bad })), 'clues')
  }
  assert.equal(L.readSavedMode(throwing), null)
  assert.equal(L.resolveMode('easy', throwing), 'show')
  assert.equal(L.resolveMode('hard', null), 'clues')
  assert.equal(L.saveMode('show', throwing), false)
  assert.equal(L.saveMode('show', null), false)
  // no window in node: the default storage lookup is simply unavailable
  assert.equal(L.readSavedMode(), null)
  assert.equal(L.resolveMode('easy'), 'show')
})

test('saveMode stores only the two valid values, and they read back', () => {
  const s = fakeStorage()
  assert.equal(L.saveMode('maybe', s), false)
  assert.equal(s._m.size, 0)
  assert.equal(L.saveMode('clues', s), true)
  assert.equal(L.readSavedMode(s), 'clues')
  assert.equal(L.saveMode('show', s), true)
  assert.equal(L.readSavedMode(s), 'show')
})

test('timer: Easy gets 4:00 when the puzzle has no timer, the others keep 3:00', () => {
  assert.equal(L.defaultTimer('easy'), '4:00')
  assert.equal(L.defaultTimer('medium'), '3:00')
  assert.equal(L.defaultTimer('hard'), '3:00')
})

// ---------------------------------------------------------------- Easy layout

function stepsOf(path) {
  const out = []
  for (let i = 1; i < path.length; i++) out.push([path[i].row - path[i - 1].row, path[i].col - path[i - 1].col])
  return out
}

test('Easy layout over 3000 seeds: every constraint holds', () => {
  for (let i = 0; i < 3000; i++) {
    const p = easyPuzzle(i, 5 + (i % 2))
    const r = L.preparePuzzle(p)
    assert.equal(r.relaid, true, `seed ${i} fell back`)
    assert.equal(r.grid.length, 6)
    assert.ok(r.grid.every((row) => row.length === 6))
    assert.equal(r.words.length, L.EASY_MAX_WORDS)
    const seen = new Set()
    for (const w of r.words) {
      assert.ok(w.word.length >= 4 && w.word.length <= 6)
      assert.equal(w.path.length, w.word.length)
      assert.equal(w.path.map((c) => r.grid[c.row][c.col]).join(''), w.word, `seed ${i} ${w.word}`)
      for (const [dr, dc] of stepsOf(w.path)) {
        assert.ok((dr === 0 && dc === 1) || (dr === 1 && dc === 0), `seed ${i} ${w.word} step ${dr},${dc} is not right/down`)
      }
      assert.ok(L.bendsOf(w.path.map((c) => [c.row, c.col])) <= L.EASY_MAX_BENDS)
      for (const c of w.path) { const k = `${c.row},${c.col}`; assert.ok(!seen.has(k), `seed ${i} overlap`); seen.add(k) }
    }
    // density: 4 words of at most 6 letters on 36 cells
    assert.ok(seen.size <= 24)
    // filler never contains a word's first letter, so a first letter always marks a real start
    const firsts = new Set(r.words.map((w) => w.word[0]))
    const wordCells = new Set(r.words.flatMap((w) => w.path.map((c) => `${c.row},${c.col}`)))
    r.grid.forEach((row, rr) => row.forEach((l, cc) => { if (!wordCells.has(`${rr},${cc}`)) assert.ok(!firsts.has(l), `seed ${i} filler ${l}`) }))
  }
})

test('Easy keeps the shortest words, in their original order', () => {
  const words = ['ASSURE', 'DOOR', 'REVEAL', 'TOTAL', 'BOOK'].map((word) => ({ word, clue: '', path: [] }))
  assert.deepEqual(L.pickEasyWords(words).map((w) => w.word), ['ASSURE', 'DOOR', 'TOTAL', 'BOOK'])
  assert.equal(L.pickEasyWords(words.slice(0, 3)).length, 3)
})

test('Easy layout is deterministic per puzzle id and differs between ids', () => {
  const a = L.preparePuzzle(easyPuzzle(7)), b = L.preparePuzzle(easyPuzzle(7))
  assert.deepEqual(a.grid, b.grid)
  const distinct = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(L.preparePuzzle(easyPuzzle(i)).grid)))
  assert.ok(distinct.size > 30)
})

test('the Easy layout mixes straight words and one-bend words', () => {
  let straight = 0, bent = 0
  for (let i = 0; i < 400; i++) for (const w of L.preparePuzzle(easyPuzzle(i)).words) (L.bendsOf(w.path.map((c) => [c.row, c.col])) === 0 ? straight++ : bent++)
  assert.ok(straight > 0.3 * (straight + bent) && bent > 0.3 * (straight + bent), `straight ${straight}, bent ${bent}`)
})

test('real stored Easy puzzles are re-laid out: same words and clues, nothing backwards, fewer cells used', () => {
  for (const p of EASY_REAL) {
    const stored = JSON.parse(p.question)
    const r = L.preparePuzzle(p)
    assert.equal(r.relaid, true)
    assert.ok(r.words.length <= 4)
    const clues = new Map(stored.words.map((w) => [w.word, w.clue]))
    for (const w of r.words) assert.equal(w.clue, clues.get(w.word))
    const storedBackward = stored.words.filter((w) => stepsOf(w.path).some(([dr, dc]) => dr < 0 || dc < 0)).length
    assert.ok(storedBackward > 0, 'fixture should be a real wandering puzzle')
    assert.ok(r.words.every((w) => stepsOf(w.path).every(([dr, dc]) => dr >= 0 && dc >= 0)))
    const used = (ws) => ws.reduce((n, w) => n + w.word.length, 0)
    assert.ok(used(r.words) < used(stored.words))
  }
})

test('Medium and Hard are returned exactly as stored', () => {
  const m = MEDIUM_REAL[0]
  const stored = JSON.parse(m.question)
  const r = L.preparePuzzle(m)
  assert.equal(r.relaid, false)
  assert.equal(r.difficulty, 'medium')
  assert.deepEqual(r.grid, stored.grid)
  assert.deepEqual(r.words.map((w) => [w.word, w.clue, w.path]), stored.words.map((w) => [w.word, w.clue, w.path]))
  const hard = { ...m, difficulty: 'hard' }
  assert.equal(L.preparePuzzle(hard).relaid, false)
  assert.deepEqual(L.preparePuzzle(hard).grid, stored.grid)
})

test('an Easy puzzle that cannot be laid out (word longer than the grid, empty data) is left as stored', () => {
  const long = { puzzleId: 'x', difficulty: 'easy', question: JSON.stringify({ grid: [['A', 'B'], ['C', 'D']], words: [{ word: 'ABCDEF', clue: 'c', path: [] }] }) }
  assert.equal(L.preparePuzzle(long).relaid, false)
  assert.equal(L.preparePuzzle({ difficulty: 'easy', question: '' }).words.length, 0)
  assert.equal(L.preparePuzzle({ difficulty: 'easy', question: 'not json' }).grid.length, 0)
})

// ---------------------------------------------------------------- selection gestures

const C = (row, col) => ({ row, col })

test('drag: press, move to neighbours, backtrack by stepping onto the previous letter', () => {
  let { sel } = L.pressCell([], C(0, 0))
  assert.deepEqual(sel, [C(0, 0)])
  sel = L.enterCell(sel, C(0, 1)); sel = L.enterCell(sel, C(1, 1))
  assert.equal(sel.length, 3)
  assert.deepEqual(L.enterCell(sel, C(3, 3)), sel, 'not adjacent: ignored')
  assert.deepEqual(L.enterCell(sel, C(0, 0)), sel, 'already used and not the previous letter: ignored')
  assert.deepEqual(L.enterCell(sel, C(0, 1)), [C(0, 0), C(0, 1)], 'stepping back removes the last letter')
})

test('tap: taps extend through neighbours, the last letter takes itself back, a far tap starts over', () => {
  let r = L.pressCell([], C(2, 2)); assert.deepEqual(r.sel, [C(2, 2)])
  r = L.pressCell(r.sel, C(2, 3)); assert.deepEqual(r.sel, [C(2, 2), C(2, 3)])
  r = L.pressCell(r.sel, C(3, 4)); assert.equal(r.sel.length, 3)
  const rel = L.releaseGesture(L.pressCell(r.sel, C(3, 4)).sel, { moved: false, tapUndo: true })
  assert.deepEqual(rel, { sel: [C(2, 2), C(2, 3)], check: 'none' })
  assert.deepEqual(L.pressCell(r.sel, C(0, 0)).sel, [C(0, 0)])
  assert.deepEqual(L.pressCell(r.sel, C(2, 2)).sel, [C(2, 2)], 'tapping an earlier letter starts a new word')
})

test('release: a drag is checked as a finished attempt, a tap only checks for a match', () => {
  assert.equal(L.releaseGesture([C(0, 0), C(0, 1)], { moved: true, tapUndo: false }).check, 'commit')
  assert.equal(L.releaseGesture([C(0, 0)], { moved: false, tapUndo: false }).check, 'auto')
})

test('a puzzle can be finished by dragging along each stored path, and by tapping each path', () => {
  for (const p of EASY_REAL) {
    const { grid, words } = L.preparePuzzle(p)
    // drag
    let found = []
    for (const w of words) {
      let sel = []
      w.path.forEach((c, i) => { sel = i === 0 ? L.pressCell([], c).sel : L.enterCell(sel, c) })
      const res = L.checkSelection(grid, sel, words, found, 'commit')
      assert.deepEqual(res, { status: 'found', word: w.word })
      found = [...found, w.word]
    }
    assert.equal(found.length, words.length)
    // tap: the last tap completes the word and auto-checks as found, earlier taps stay pending
    found = []
    for (const w of words) {
      let sel = []
      w.path.forEach((c, i) => {
        sel = L.pressCell(sel, c).sel
        const res = L.checkSelection(grid, sel, words, found, 'auto')
        assert.equal(res.status, i === w.path.length - 1 ? 'found' : 'pending', `${w.word} tap ${i}`)
      })
      found = [...found, w.word]
    }
  }
})

test('checkSelection: wrong drags and over-long taps are wrong, short drags are cleared silently, found words are not found twice', () => {
  const grid = [['C', 'A', 'T'], ['X', 'X', 'X'], ['X', 'X', 'X']]
  const words = [{ word: 'CAT', path: [] }]
  const sel = (...cells) => cells.map(([r, c]) => C(r, c))
  assert.equal(L.checkSelection(grid, sel([0, 0], [1, 0], [2, 0]), words, [], 'commit').status, 'wrong')
  assert.equal(L.checkSelection(grid, sel([0, 0], [0, 1]), words, [], 'commit').status, 'clear')
  assert.equal(L.checkSelection(grid, sel([0, 0], [0, 1]), words, [], 'auto').status, 'pending')
  assert.equal(L.checkSelection(grid, sel([0, 0], [1, 0], [2, 0], [2, 1]), words, [], 'auto').status, 'wrong')
  assert.equal(L.checkSelection(grid, sel([0, 0], [0, 1], [0, 2]), words, ['CAT'], 'commit').status, 'wrong')
})

test('nextCells lists the free neighbours of the last letter, inside the grid', () => {
  assert.deepEqual(L.nextCells([], 6, 6), [])
  assert.equal(L.nextCells([C(0, 0)], 6, 6).length, 3)
  assert.equal(L.nextCells([C(3, 3)], 6, 6).length, 8)
  assert.equal(L.nextCells([C(3, 3), C(3, 4)], 6, 6).length, 7)
})

// ---------------------------------------------------------------- hints

test('hint walks through the unfound words and wraps round; nothing left means no hint', () => {
  const words = [{ word: 'AAA' }, { word: 'BBB' }, { word: 'CCC' }]
  assert.equal(L.nextHintWord(words, [], null), 'AAA')
  assert.equal(L.nextHintWord(words, [], 'AAA'), 'BBB')
  assert.equal(L.nextHintWord(words, [], 'CCC'), 'AAA')
  assert.equal(L.nextHintWord(words, ['AAA'], 'AAA'), 'BBB', 'the hinted word was found: restart at the first open word')
  assert.equal(L.nextHintWord(words, ['AAA', 'BBB', 'CCC'], null), null)
})

test('a hint points at the first letter of the word: the stored path start, or the first matching letter on the grid', () => {
  const grid = [['X', 'D'], ['O', 'G']]
  assert.deepEqual(L.startCellFor(grid, { word: 'DOG', path: [C(0, 1), C(1, 0), C(1, 1)] }), C(0, 1))
  assert.deepEqual(L.startCellFor(grid, { word: 'DOG', path: [C(0, 0)] }), C(0, 1), 'stale path: search the grid')
  assert.equal(L.startCellFor(grid, { word: 'ZED', path: [] }), null)
  for (const p of EASY_REAL) {
    const { grid: g, words } = L.preparePuzzle(p)
    for (const w of words) assert.deepEqual(L.startCellFor(g, w), w.path[0])
  }
})

// ---------------------------------------------------------------- list text helpers

test('clue masking and the letter count label', () => {
  assert.equal(L.lettersLabel(1), '1 letter')
  assert.equal(L.lettersLabel(6), '6 letters')
  assert.equal(L.clueGivesAwayWord({ word: 'CENTER', clue: 'Center upon' }), true)
  assert.equal(L.clueGivesAwayWord({ word: 'START', clue: 'Find: START' }), true)
  assert.equal(L.clueGivesAwayWord({ word: 'REVEAL', clue: 'Make visible' }), false)
})
