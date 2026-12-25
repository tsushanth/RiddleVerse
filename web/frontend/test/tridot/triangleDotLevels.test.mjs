// Triangle Dot Memory: each level (Easy..Master) plays a different board, whatever form the page gives the level in;
// the memorize time grows with level; and the board colours clear WCAG non-text contrast (3:1) on the board panel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as L from '../../src/components/puzzles/triangleDotLevels.js'

function seeded(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}

test('each level 1..5 produces a different rows and dots count', () => {
  const seen = []
  for (let level = 1; level <= 5; level++) {
    const p = L.generateTrianglePuzzle(level, seeded(level))
    const q = JSON.parse(p.question)
    const answer = JSON.parse(p.answer)
    assert.equal(q.positions.length, (q.rows * (q.rows + 1)) / 2, `level ${level} triangle size`)
    assert.equal(new Set(answer).size, answer.length, `level ${level} distinct dots`)
    assert.ok(answer.every((i) => i >= 0 && i < q.positions.length))
    seen.push([q.rows, answer.length])
  }
  assert.deepEqual(seen, [[3, 3], [4, 5], [5, 7], [6, 9], [7, 12]])
  assert.equal(new Set(seen.map(([r]) => r)).size, 5)
  assert.equal(new Set(seen.map(([, d]) => d)).size, 5)
})

test('the page level as a number, numeric string or label maps to the same board', () => {
  // The page passes 1..5 (the old generator only knew 'easy' / 'hard', so every number fell to medium).
  const forms = [[1, '1', 'easy', 'Easy'], [2, '2', 'medium', 'Medium'], [3, '3', 'hard', 'HARD'], [4, '4', 'expert', 'Expert'], [5, '5', 'master', 'Master']]
  forms.forEach((group, i) => group.forEach((d) => assert.equal(L.levelIndex(d), i, String(d))))
  for (const junk of [undefined, null, '', 'nope', NaN]) assert.equal(L.levelIndex(junk), 1)
  assert.equal(L.levelIndex(9), 4)
  assert.equal(L.levelIndex(0), 0)
})

test('memorize and recall times grow with level and format as m:ss', () => {
  const m = L.TRIANGLE_LEVELS.map((c) => c.memorizeSeconds)
  const r = L.TRIANGLE_LEVELS.map((c) => c.recallSeconds)
  for (let i = 1; i < 5; i++) { assert.ok(m[i] > m[i - 1]); assert.ok(r[i] > r[i - 1]) }
  assert.equal(L.clock(4), '0:04')
  assert.equal(L.clock(80), '1:20')
  assert.equal(L.generateTrianglePuzzle(5, seeded(1)).timer, '1:20')
})

test('the component hides the board on the timer, not a fixed 3 s timeout, and shows the level memorize time', () => {
  const src = readFileSync(new URL('../../src/components/puzzles/TriangleDotMemoryPuzzle.jsx', import.meta.url), 'utf8')
  assert.ok(!/setTimeout\(\(\) => setPhase/.test(src))
  assert.ok(src.includes('clock(cfg.memorizeSeconds)'))
  assert.ok(!src.includes("'0:05'"))
})

const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0)
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('board colours are at least 3:1 against the panel (WCAG 1.4.11); labels at least 4.5:1', () => {
  const src = readFileSync(new URL('../../src/components/puzzles/TriangleDotMemoryPuzzle.jsx', import.meta.url), 'utf8')
  const color = (name) => src.match(new RegExp(`${name} = '(#[0-9a-f]{6})'`))[1]
  const panel = color('PANEL')
  for (const name of ['DOT', 'SLOT_RING', 'RIGHT', 'WRONG']) assert.ok(ratio(color(name), panel) >= 3, `${name} ${ratio(color(name), panel).toFixed(2)}`)
  // check mark on green, cross on red
  assert.ok(ratio('#052e16', color('RIGHT')) >= 3)
  assert.ok(ratio('#ffffff', color('WRONG')) >= 3)
  // labels: white, amber-300 (#fcd34d)
  assert.ok(ratio('#ffffff', panel) >= 4.5)
  assert.ok(ratio('#fcd34d', panel) >= 4.5)
})

test('the puzzle page ignores a reply for an older load (level switch race)', () => {
  const src = readFileSync(new URL('../../src/pages/PuzzlePage.jsx', import.meta.url), 'utf8')
  assert.ok(src.includes('fetchPuzzleMutation.mutate(++loadSeq.current)'))
  assert.equal((src.match(/if \(seq !== loadSeq\.current\) return/g) || []).length, 2)
  assert.equal((src.match(/fetchPuzzleMutation\.mutate\(/g) || []).length, 1, 'every load goes through loadPuzzle')
})
