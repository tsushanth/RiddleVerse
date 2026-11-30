import test from 'node:test'
import assert from 'node:assert/strict'
import { TUTORIALS, getTutorial } from '../../src/components/tutorial/tutorialData.js'
import { boardAt, tapResult, canAdvance, focusCells, isLastStep, validateTutorial, tapList, builtWord, progressOf } from '../../src/components/tutorial/tutorialLogic.js'
import { LINKUP_GROUPS, TRAIL_PATH } from '../../src/components/tutorial/tutorialData.js'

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

test('Word Hive: every spelled word uses only hive letters, includes the centre letter and is at least four long; the last is a pangram', () => {
  const t = TUTORIALS.wordhive
  const letters = t.board.cells.map((c) => c.v)
  const centre = t.board.cells.find((c) => c.tone === 'center').v
  assert.equal(letters.length, 7)
  assert.equal(new Set(letters).size, 7, 'seven distinct letters')
  const spelled = []
  t.steps.forEach((s, i) => {
    if (!s.taps || !s.taps.word) return
    const w = builtWord(t, i, true)
    assert.equal(w, tapList(s).map((tp) => letters[tp.cell]).join(''))
    assert.ok(w.length >= 4, `${w} is at least four letters`)
    assert.ok(w.includes(centre), `${w} has the centre letter`)
    assert.ok([...w].every((ch) => letters.includes(ch)), `${w} only uses hive letters`)
    spelled.push(w)
  })
  assert.deepEqual(spelled, ['RAIN', 'RETAINS'])
  assert.equal(new Set([...spelled[1]]).size, 7, 'RETAINS uses all seven letters')
  // the step that says TINS has no centre letter is true
  assert.ok([...'TINS'].every((ch) => letters.includes(ch)) && !'TINS'.includes(centre))
  // the word builds up letter by letter and the hive returns to normal after each word
  const i = t.steps.findIndex((s) => s.taps && s.taps.word)
  assert.equal(builtWord(t, i, 2), 'RA')
  assert.equal(builtWord(t, i, 0), '')
  assert.deepEqual(boardAt(t, i, true).cells.map((c) => c.tone), t.board.cells.map((c) => c.tone))
})

test('Linkup: 16 distinct words in four groups of four, each solved group is exactly one of them, and every word ends up solved', () => {
  const t = TUTORIALS.linkup
  const words = t.board.cells.slice(0, 16).map((c) => c.v)
  assert.equal(new Set(words).size, 16)
  const groups = Object.values(LINKUP_GROUPS)
  assert.deepEqual(groups.flat().sort((a, b) => a - b), Array.from({ length: 16 }, (_, k) => k), 'groups partition the 16 words')
  assert.ok(groups.every((g) => g.length === 4))
  const names = Object.fromEntries(Object.entries(LINKUP_GROUPS).map(([k, g]) => [k, g.map((i) => words[i]).sort().join(',')]))
  assert.equal(names.g1, 'BLUE,GREEN,PINK,RED')
  assert.equal(names.g2, 'APPLE,LIME,PEAR,PLUM')
  assert.equal(names.g3, 'BIRD,CAT,DOG,FISH')
  assert.equal(names.g4, 'CIRCLE,HEART,SQUARE,STAR')
  // each tapped step selects one whole group and then presses Submit (cell 16)
  const picked = []
  t.steps.forEach((s) => {
    const list = tapList(s)
    if (!list.length) return
    assert.equal(list[list.length - 1].cell, 16, 'ends with Submit')
    picked.push(list.slice(0, -1).map((tp) => tp.cell).sort((a, b) => a - b))
  })
  assert.deepEqual(picked, [LINKUP_GROUPS.g1, LINKUP_GROUPS.g2, LINKUP_GROUPS.g3].map((g) => [...g].sort((a, b) => a - b)))
  const fb = finalBoard(t)
  for (const [tone, g] of Object.entries(LINKUP_GROUPS)) for (const i of g) assert.equal(fb.cells[i].tone, tone, `word ${words[i]} solved as ${tone}`)
  // the overlap the lesson points out: LIME also reads as a colour but the colours group is already full
  assert.ok(LINKUP_GROUPS.g2.includes(words.indexOf('LIME')) && !LINKUP_GROUPS.g1.includes(words.indexOf('LIME')))
})

test('Trail: the drawn line is a continuous path over every square once, reaches the dots in order and never crosses the wall', () => {
  const t = TUTORIALS.trail
  const b = t.board
  const cells = t.steps.flatMap((s) => tapList(s).map((tp) => tp.cell))
  assert.deepEqual(cells, TRAIL_PATH)
  assert.equal(new Set(cells).size, b.rows * b.cols, 'every square once')
  const adj = (a, c) => Math.abs(Math.floor(a / b.cols) - Math.floor(c / b.cols)) + Math.abs((a % b.cols) - (c % b.cols)) === 1
  for (let k = 1; k < cells.length; k++) assert.ok(adj(cells[k - 1], cells[k]), `step ${k} is next to the last square`)
  const walls = new Set(b.walls.flatMap(([x, y]) => [`${x}-${y}`, `${y}-${x}`]))
  for (let k = 1; k < cells.length; k++) assert.ok(!walls.has(`${cells[k - 1]}-${cells[k]}`), `no wall crossed at step ${k}`)
  const dots = b.cells.map((c, i) => [c.v, i]).filter(([v]) => v).sort((x, y) => Number(x[0]) - Number(y[0]))
  assert.equal(cells[0], dots[0][1], 'starts on dot 1')
  const order = dots.map(([, i]) => cells.indexOf(i))
  assert.deepEqual(order, [...order].sort((x, y) => x - y), 'dots reached in numeric order')
  assert.equal(cells[cells.length - 1], dots[dots.length - 1][1], 'ends on the last dot')
  const fb = finalBoard(t)
  assert.ok(fb.cells.every((c) => c.tone === 'path' || c.tone === 'head'), 'the whole board is covered at the end')
  assert.equal(fb.cells.filter((c) => c.tone === 'head').length, 1, 'one head')
  // the wall really sits between two squares the lesson points at
  assert.ok(t.steps[1].focus.every((i) => b.walls.flat().includes(i)))
})

test('multi-tap steps: progress is counted, taps must come in order, Next waits for the last tap', () => {
  const t = TUTORIALS.trail
  const i = t.steps.findIndex((s) => tapList(s).length === 3)
  assert.equal(progressOf(t.steps[i], 2), 2)
  assert.equal(progressOf(t.steps[i], 99), 3)
  assert.equal(progressOf(t.steps[i], true), 3)
  assert.equal(tapResult(t, i, 0, 1), 'wrong', 'cannot skip ahead')
  assert.equal(tapResult(t, i, 0, 0), 'done')
  assert.equal(tapResult(t, i, 1, 1), 'done')
  assert.equal(tapResult(t, i, 3, 2), 'ignore')
  assert.equal(canAdvance(t, i, 2), false)
  assert.equal(canAdvance(t, i, 3), true)
  assert.deepEqual(focusCells(t, i, 1), [1])
})
