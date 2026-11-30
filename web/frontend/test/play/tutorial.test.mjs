import test from 'node:test'
import assert from 'node:assert/strict'
import { TUTORIALS, getTutorial } from '../../src/components/tutorial/tutorialData.js'
import { boardAt, tapResult, canAdvance, focusCells, isLastStep, validateTutorial } from '../../src/components/tutorial/tutorialLogic.js'

const last = (t) => t.steps.length - 1
const finalBoard = (t) => boardAt(t, last(t), false)
const grid = (b) => Array.from({ length: b.rows }, (_, r) => b.cells.slice(r * b.cols, (r + 1) * b.cols).map((c) => c.v))
const isLatin = (g) => {
  const n = g.length
  const want = Array.from({ length: n }, (_, i) => String(i + 1)).join('')
  const rowsOk = g.every((row) => [...row].sort().join('') === want)
  const colsOk = Array.from({ length: n }, (_, c) => g.map((row) => row[c]).sort().join('')).every((s) => s === want)
  return rowsOk && colsOk
}

test('every tutorial is structurally valid and has an entry', () => {
  for (const [slug, t] of Object.entries(TUTORIALS)) {
    assert.equal(t.slug, slug)
    assert.deepEqual(validateTutorial(t), [], slug)
    assert.equal(getTutorial(slug), t)
    assert.equal(getTutorial(slug.toUpperCase()), t)
  }
  assert.equal(getTutorial('nope'), null)
  assert.equal(getTutorial(undefined), null)
})

test('the validator rejects broken data', () => {
  const t = structuredClone(TUTORIALS.lightflip)
  t.steps[1].tap.cell = 99
  assert.ok(validateTutorial(t).some((p) => /out of range/.test(p)))
  const u = structuredClone(TUTORIALS.lightflip)
  u.steps[1].say = ' '
  assert.ok(validateTutorial(u).some((p) => /no text/.test(p)))
  const v = structuredClone(TUTORIALS.signgrid)
  v.board.signsH.pop()
  assert.ok(validateTutorial(v).some((p) => /signsH/.test(p)))
  const w = structuredClone(TUTORIALS.cagemath)
  w.steps[w.steps.length - 1].tap = { cell: 0, set: { 0: { v: '1' } } }
  assert.ok(validateTutorial(w).some((p) => /last step/.test(p)))
})

test('step flow: a tap step blocks Next until it is done, wrong taps change nothing', () => {
  const t = TUTORIALS.lightflip
  assert.equal(canAdvance(t, 0, false), true)
  assert.equal(canAdvance(t, 1, false), false)
  assert.equal(canAdvance(t, 1, true), true)
  assert.equal(tapResult(t, 1, false, 0), 'done')
  assert.equal(tapResult(t, 1, false, 5), 'wrong')
  assert.equal(tapResult(t, 1, true, 0), 'ignore')
  assert.equal(tapResult(t, 0, false, 0), 'ignore')
  assert.deepEqual(focusCells(t, 1, false), [0])
  assert.deepEqual(focusCells(t, 0, false), t.steps[0].focus)
  assert.deepEqual(focusCells(t, 1, true), [])
  assert.equal(isLastStep(t, last(t)), true)
  assert.equal(isLastStep(t, 0), false)
  assert.deepEqual(boardAt(t, 1, false).cells, t.board.cells)
  assert.notDeepEqual(boardAt(t, 1, true).cells, t.board.cells)
})

test('Light Flip: each scripted tap flips exactly what the real rule flips and ends with every light off', () => {
  const t = TUTORIALS.lightflip
  const b = t.board
  let on = b.cells.map((c) => c.tone === 'on')
  const flip = (i) => {
    const r = Math.floor(i / b.cols), c = i % b.cols
    for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc
      if (rr >= 0 && rr < b.rows && cc >= 0 && cc < b.cols) on[rr * b.cols + cc] = !on[rr * b.cols + cc]
    }
  }
  t.steps.forEach((s, i) => {
    if (!s.tap) return
    flip(s.tap.cell)
    assert.deepEqual(boardAt(t, i, true).cells.map((c) => c.tone === 'on'), on, `step ${i} patch matches the rule`)
  })
  assert.equal(on.some(Boolean), false)
  assert.equal(finalBoard(t).cells.every((c) => c.tone === 'off'), true)
})

test('Cage Math: the finished grid is a Latin square and every cage reaches its target', () => {
  const t = TUTORIALS.cagemath
  const fb = finalBoard(t)
  const g = grid(fb)
  assert.ok(isLatin(g), 'rows and columns hold 1..3 once')
  const cages = {}
  fb.cells.forEach((c, i) => { (cages[c.cage] ||= []).push(i) })
  assert.equal(Object.keys(cages).length, 6)
  for (const [id, idxs] of Object.entries(cages)) {
    const label = idxs.map((i) => fb.cells[i].label).find(Boolean)
    assert.ok(label, `cage ${id} has a label`)
    const vals = idxs.map((i) => Number(fb.cells[i].v))
    const sign = /[^0-9]$/.test(label) ? label.slice(-1) : ''
    const target = Number(label.replace(/[^0-9]/g, ''))
    let got
    if (idxs.length === 1) got = vals[0]
    else if (sign === '+') got = vals.reduce((a, b) => a + b, 0)
    else if (sign === '×') got = vals.reduce((a, b) => a * b, 1)
    else if (sign === '−') got = Math.max(...vals) - Math.min(...vals)
    else if (sign === '÷') got = Math.max(...vals) / Math.min(...vals)
    assert.equal(got, target, `cage ${id} ${label}`)
    if (idxs.length > 1) {
      // cages are connected: every cell touches another cell of the cage
      for (const i of idxs) assert.ok(idxs.some((j) => j !== i && Math.abs(Math.floor(i / 3) - Math.floor(j / 3)) + Math.abs((i % 3) - (j % 3)) === 1), `cage ${id} connected`)
    }
  }
  // the opening board has no digits and no sample cell is revealed early
  assert.ok(t.board.cells.every((c) => c.v === '' || c.tone === 'given'))
})

test('Sign Grid: the finished grid is a Latin square, the given digit survives and every sign is true', () => {
  const t = TUTORIALS.signgrid
  const fb = finalBoard(t)
  const g = grid(fb)
  assert.ok(isLatin(g))
  assert.equal(g[1][1], '1')
  const { signsH, signsV } = fb
  for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
    const a = Number(g[r][c]), b = Number(g[r][c + 1])
    assert.equal(signsH[r][c] === '<' ? a < b : a > b, true, `H ${r},${c}`)
  }
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const a = Number(g[r][c]), b = Number(g[r + 1][c])
    assert.equal(signsV[r][c] === '∧' ? a < b : a > b, true, `V ${r},${c}`)
  }
  // each tap step fills only cells that were empty
  t.steps.forEach((s, i) => {
    if (!s.tap) return
    const before = boardAt(t, i, false)
    for (const k of Object.keys(s.tap.set)) assert.equal(before.cells[Number(k)].v, '', `step ${i} fills an empty cell ${k}`)
  })
})

test('Cage Math and Sign Grid: a tap step never fills a cell that is already filled', () => {
  for (const slug of ['cagemath', 'signgrid']) {
    const t = TUTORIALS[slug]
    t.steps.forEach((s, i) => {
      if (!s.tap) return
      const before = boardAt(t, i, false)
      for (const k of Object.keys(s.tap.set)) assert.equal(before.cells[Number(k)].v, '', `${slug} step ${i} cell ${k}`)
    })
  }
})
