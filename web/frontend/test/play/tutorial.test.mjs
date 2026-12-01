import test from 'node:test'
import assert from 'node:assert/strict'
import { TUTORIALS, getTutorial } from '../../src/components/tutorial/tutorialData.js'
import { actionsOf, stateAt, targetAt, actResult, canAdvance as guidedCanAdvance } from '../../src/components/tutorial/guidedLogic.js'
import { PRACTICE, isCracked } from '../../src/components/tutorial/crackerModel.js'
import { boardAt, tapResult, canAdvance, focusCells, isLastStep, validateTutorial, tapList, builtWord, progressOf } from '../../src/components/tutorial/tutorialLogic.js'
import { LINKUP_GROUPS, TRAIL_PATH, SUDOKU_GIVENS, BIN_GIVENS, PX_SOL, CONDUIT_START, PIPE, LB_WORD, CC_SECRET, CC_GUESSES, CC_SYMBOLS, TT_STEPS, RD_ANSWER, REGIONS, WG_GUESSES, WG_ANSWER, LADDER, wgFeedback } from '../../src/components/tutorial/tutorialData.js'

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

// ---------- batch 3: Sudoku, Binary Grid, Crowns, Slide Tiles, Word Guess, Word Ladder ----------
const filledBy = (t, stepIndex, progress = true) => boardAt(t, stepIndex, progress).cells.map((c) => c.v)
const tapSteps = (t) => t.steps.map((s, i) => [s, i]).filter(([s]) => tapList(s).length)

// Place the cells of a tap's patch in any order, each only when the game's rule forces it. Returns false if some cell is never forced.
function placeForced(values, set, forcedFn) {
  const todo = Object.entries(set).map(([k, c]) => [Number(k), c.v])
  const cur = values.slice()
  let progressed = true
  while (todo.length && progressed) {
    progressed = false
    for (let k = 0; k < todo.length; k++) {
      const [i, v] = todo[k]
      if (forcedFn(cur, i) === v) { cur[i] = v; todo.splice(k, 1); progressed = true; break }
    }
  }
  return todo.length === 0
}

test('Sudoku 4x4: unique solution, boxes are the four 2x2 blocks, every fill is the only candidate left', () => {
  const t = TUTORIALS.sudoku
  const peers = (i) => {
    const r = Math.floor(i / 4), c = i % 4, s = new Set()
    for (let k = 0; k < 4; k++) { s.add(r * 4 + k); s.add(k * 4 + c) }
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) s.add((Math.floor(r / 2) * 2 + a) * 4 + Math.floor(c / 2) * 2 + b)
    s.delete(i); return s
  }
  // boxes in the data are the 2x2 blocks
  const boxes = {}
  t.board.cells.forEach((c, i) => { (boxes[c.cage] ||= []).push(i) })
  for (const idxs of Object.values(boxes)) assert.equal(idxs.length, 4)
  for (const idxs of Object.values(boxes)) assert.equal(new Set(idxs.map((i) => `${Math.floor(Math.floor(i / 4) / 2)}${Math.floor((i % 4) / 2)}`)).size, 1, 'a box is one 2x2 block')
  // solution count from the givens
  const g = Array(16).fill(0); for (const [i, v] of Object.entries(SUDOKU_GIVENS)) g[i] = v
  let count = 0
  const rec = (k) => {
    if (count > 1) return
    while (k < 16 && g[k]) k++
    if (k === 16) { count++; return }
    for (let v = 1; v <= 4; v++) if ([...peers(k)].every((p) => g[p] !== v)) { g[k] = v; rec(k + 1); g[k] = 0 }
  }
  rec(0)
  assert.equal(count, 1, 'exactly one solution')
  const forced = (cur, i) => {
    const cand = [1, 2, 3, 4].filter((v) => [...peers(i)].every((p) => Number(cur[p] || 0) !== v))
    return cand.length === 1 ? String(cand[0]) : null
  }
  for (const [s, i] of tapSteps(t)) assert.ok(placeForced(filledBy(t, i, false), s.tap.set, forced), `step ${i}: every fill is forced`)
  const fb = finalBoard(t)
  assert.ok(isLatin(grid(fb)))
  const bvals = Object.values(boxes).map((idxs) => idxs.map((i) => fb.cells[i].v).sort().join(''))
  assert.ok(bvals.every((v) => v === '1234'), 'every box holds 1-4')
  for (const [i, v] of Object.entries(SUDOKU_GIVENS)) assert.equal(fb.cells[i].v, String(v), 'givens never change')
})

test('Binary Grid: unique solution, the final grid obeys all three rules, every fill is forced by pair, gap or balance', () => {
  const t = TUTORIALS.binarygrid
  const validLine = (l) => l.filter((x) => x === '0').length === 2 && !l.some((x, i) => i < 2 && x === l[i + 1] && x === l[i + 2])
  const rowsOf = (v) => [0, 1, 2, 3].map((r) => v.slice(r * 4, r * 4 + 4))
  const colsOf = (v) => [0, 1, 2, 3].map((c) => [0, 1, 2, 3].map((r) => v[r * 4 + c]))
  const okGrid = (v) => [...rowsOf(v), ...colsOf(v)].every(validLine) && new Set(rowsOf(v).map((r) => r.join(''))).size === 4 && new Set(colsOf(v).map((r) => r.join(''))).size === 4
  // brute-force solution count from the givens
  let count = 0
  for (let m = 0; m < 1 << 16; m++) {
    const v = Array.from({ length: 16 }, (_, i) => String((m >> i) & 1))
    if (Object.entries(BIN_GIVENS).every(([i, d]) => v[i] === String(d)) && okGrid(v)) count++
  }
  assert.equal(count, 1, 'exactly one solution')
  const line = (cur, idxs) => idxs.map((i) => cur[i] || null)
  const forced = (cur, i) => {
    const r = Math.floor(i / 4), c = i % 4
    for (const idxs of [[0, 1, 2, 3].map((k) => r * 4 + k), [0, 1, 2, 3].map((k) => k * 4 + c)]) {
      const l = line(cur, idxs), p = idxs.indexOf(i)
      for (let a = 0; a < 3; a++) if (l[a] && l[a] === l[a + 1]) for (const e of [a - 1, a + 2]) if (e === p) return l[a] === '0' ? '1' : '0' // pair
      for (let a = 0; a < 2; a++) if (l[a] && l[a] === l[a + 2] && a + 1 === p) return l[a] === '0' ? '1' : '0' // gap
      for (const d of ['0', '1']) if (l.filter((x) => x === d).length === 2) return d === '0' ? '1' : '0' // balance
    }
    return null
  }
  for (const [s, i] of tapSteps(t)) assert.ok(placeForced(filledBy(t, i, false), s.tap.set, forced), `step ${i}: every fill is forced`)
  const fv = finalBoard(t).cells.map((c) => c.v)
  assert.ok(okGrid(fv), 'final grid obeys every rule')
  for (const [i, d] of Object.entries(BIN_GIVENS)) assert.equal(fv[i], String(d))
})

test('Crowns: the layout has one solution; every crown is the last square of its region; every X is truly ruled out', () => {
  const t = TUTORIALS.crowns
  const N = 4
  const nb = (a, b) => a !== b && Math.abs(Math.floor(a / N) - Math.floor(b / N)) <= 1 && Math.abs((a % N) - (b % N)) <= 1
  assert.deepEqual(t.board.cells.map((c) => c.cage), REGIONS)
  assert.equal(new Set(REGIONS).size, 4)
  // regions are connected
  for (const id of new Set(REGIONS)) {
    const cells = REGIONS.map((r, i) => (r === id ? i : -1)).filter((i) => i >= 0)
    const seen = new Set([cells[0]]); const q = [cells[0]]
    while (q.length) { const a = q.pop(); for (const b of cells) if (!seen.has(b) && Math.abs(Math.floor(a / N) - Math.floor(b / N)) + Math.abs((a % N) - (b % N)) === 1) { seen.add(b); q.push(b) } }
    assert.equal(seen.size, cells.length, `region ${id} is connected`)
  }
  // solution count by permutation search
  const perms = (n) => (n === 1 ? [[0]] : perms(n - 1).flatMap((p) => Array.from({ length: n }, (_, k) => [...p.slice(0, k), n - 1, ...p.slice(k)])))
  const sols = perms(N).map((p) => p.map((c, r) => r * N + c)).filter((cells) => !cells.some((a, x) => cells.some((b, y) => x < y && nb(a, b))) && new Set(cells.map((c) => REGIONS[c])).size === N)
  assert.equal(sols.length, 1)
  const placed = []
  const xed = new Set()
  t.steps.forEach((s, i) => {
    const list = tapList(s)
    if (!list.length) return
    // two taps on one square: first an X, then a crown (the game cycles empty -> X -> crown)
    assert.equal(list.length, 2, `step ${i}: two taps per crown`)
    assert.equal(list[0].cell, list[1].cell)
    assert.equal(list[0].set[list[0].cell].tone, 'x')
    assert.equal(list[1].set[list[1].cell].tone, 'crown')
    const cell = list[0].cell
    const live = (j) => !xed.has(j) && !placed.includes(j)
    const regionLive = REGIONS.map((r, j) => (r === REGIONS[cell] && live(j) ? j : -1)).filter((j) => j >= 0)
    assert.deepEqual(regionLive, [cell], `step ${i}: the crown is the only square left in its region`)
    placed.push(cell)
    for (const [k, c] of Object.entries(list[1].set)) {
      const j = Number(k)
      if (c.tone !== 'x') continue
      const reason = placed.some((p) => Math.floor(p / N) === Math.floor(j / N) || p % N === j % N || nb(p, j) || (REGIONS[p] === REGIONS[j] && p !== j))
      assert.ok(reason, `step ${i}: X at ${j} is ruled out by a placed crown`)
      xed.add(j)
    }
  })
  assert.deepEqual([...placed].sort((a, b) => a - b), sols[0])
  const fb = finalBoard(t)
  assert.equal(fb.cells.filter((c) => c.tone === 'crown').length, 4)
})

test('Slide Tiles: every slide moves a tile into the neighbouring gap and the board ends in order with the gap in the corner', () => {
  const t = TUTORIALS.slidetiles
  let cur = t.board.cells.map((c) => c.v)
  tapSteps(t).forEach(([s, i]) => {
    const tapped = s.tap.cell
    const gapAt = cur.indexOf('')
    const d = Math.abs(Math.floor(tapped / 3) - Math.floor(gapAt / 3)) + Math.abs((tapped % 3) - (gapAt % 3))
    assert.equal(d, 1, `step ${i}: the tile is next to the gap`)
    const next = cur.slice(); next[gapAt] = cur[tapped]; next[tapped] = ''
    assert.deepEqual(filledBy(t, i, true), next, `step ${i}: the patch equals the real slide`)
    cur = next
  })
  assert.deepEqual(cur, ['1', '2', '3', '4', '5', '6', '7', '8', ''])
})

test('Word Guess: the colours are the real feedback for each guess, guesses never reuse a known-absent letter, the last guess is the answer', () => {
  const t = TUTORIALS.wordguess
  assert.equal(t.answer, WG_ANSWER)
  const absent = new Set()
  tapSteps(t).forEach(([s, i], k) => {
    const guess = WG_GUESSES[k]
    assert.equal(guess.length, 5)
    const row = boardAt(t, i, true).cells.slice(k * 5, k * 5 + 5)
    assert.equal(row.map((c) => c.v).join(''), guess)
    assert.deepEqual(row.map((c) => c.tone), wgFeedback(guess, WG_ANSWER), `guess ${guess}`)
    assert.ok([...guess].every((ch) => !absent.has(ch)), `${guess} does not reuse a letter known to be absent`)
    row.forEach((c, p) => { if (c.tone === 'miss' && !WG_ANSWER.includes(guess[p])) absent.add(guess[p]) })
    assert.equal(s.tap.cell, 15, 'the tap is Enter')
  })
  assert.equal(WG_GUESSES[WG_GUESSES.length - 1], WG_ANSWER)
  // known feedback cases: duplicates are handled like the real game
  assert.deepEqual(wgFeedback('EERIE', 'CRANE'), ['miss', 'miss', 'near', 'miss', 'right'])
})

test('Word Ladder: each step changes exactly one letter, no word repeats, par equals the steps, each tap is the changed letter', () => {
  const t = TUTORIALS.wordladder
  assert.deepEqual(t.ladder, LADDER)
  assert.equal(new Set(LADDER).size, LADDER.length, 'no repeated word')
  const steps = LADDER.length - 1
  const changedAt = []
  for (let r = 1; r < LADDER.length; r++) {
    const diff = [...LADDER[r]].map((ch, k) => (ch !== LADDER[r - 1][k] ? k : -1)).filter((k) => k >= 0)
    assert.equal(diff.length, 1, `${LADDER[r - 1]} -> ${LADDER[r]} changes one letter`)
    changedAt.push(diff[0])
  }
  const taps = tapSteps(t).map(([s]) => s.tap.cell)
  assert.deepEqual(taps, changedAt.map((k, r) => (r + 1) * 4 + k), 'each tap is the changed letter')
  assert.equal(steps, 4)
  assert.ok(t.steps.some((s) => /par/.test(s.tap?.ok || '')))
  const fb = finalBoard(t)
  for (let r = 0; r < LADDER.length; r++) assert.equal(fb.cells.slice(r * 4, r * 4 + 4).map((c) => c.v).join(''), LADDER[r])
  assert.ok(fb.cells.slice(16).every((c) => c.tone === 'right'), 'the target is marked reached')
})

// ---------- batch 4: Tile Merge, Safe Sweep, Pixel Logic, Piece Pack, Crate Shift (checked against the games' own engines) ----------
import * as TM from '../../src/components/puzzles/classic/tileMergeLogic.js'
import * as SS from '../../src/components/puzzles/classic/safeSweepLogic.js'
import * as NG from '../../src/components/puzzles/spatial/engine/nonogram.js'
import * as PP from '../../src/components/puzzles/spatial/engine/piecepack.js'
import * as CS from '../../src/components/puzzles/spatial/engine/crateshift.js'

test('Tile Merge: each swipe is what the real game does (slide + merge once), plus one new 2 or 4 in an empty square', () => {
  const t = TUTORIALS.tilemerge
  const val = (c) => (c.v ? Number(c.v) : 0)
  let cur = t.board.cells.slice(0, 16).map(val)
  const dirs = ['left', 'up']
  const swipes = tapSteps(t)
  assert.equal(swipes.length, dirs.length)
  swipes.forEach(([s, i], k) => {
    const g = { cells: cur.slice(), score: 0, moves: 0, seed: 7, reachedTarget: false, prev: null }
    const real = TM.move(g, dirs[k], 128)
    assert.notEqual(real, g, 'the swipe really moves something')
    const mine = boardAt(t, i, true).cells.slice(0, 16).map(val)
    // the real game adds one random tile; ours adds one scripted tile: everything else must be identical
    const diff = mine.map((v, j) => (v !== real.cells[j] ? j : -1)).filter((j) => j >= 0)
    const spawned = mine.map((v, j) => (v && !real.cells[j] ? j : -1)).filter((j) => j >= 0)
    const realSpawn = real.cells.map((v, j) => (v && !mine[j] ? j : -1)).filter((j) => j >= 0)
    assert.ok(diff.length <= 2, `step ${i}: boards differ only at the new tile`)
    assert.ok(diff.every((j) => spawned.includes(j) || realSpawn.includes(j) || (mine[j] === 2 || mine[j] === 4) || (real.cells[j] === 2 || real.cells[j] === 4)), `step ${i}: only spawn squares differ`)
    assert.equal(mine.filter(Boolean).length, real.cells.filter(Boolean).length, `step ${i}: same number of tiles`)
    const slid = real.cells.slice(); realSpawn.forEach((j) => { slid[j] = 0 })
    const minus = mine.slice(); spawned.forEach((j) => { minus[j] = 0 })
    // remove the (single) scripted spawn from ours and the real spawn from theirs: the remaining boards are equal
    assert.deepEqual(spawned.length === 1 ? minus : mine, spawned.length === 1 ? slid : real.cells, `step ${i}: slide and merge match the real rule`)
    assert.ok([2, 4].includes(mine[spawned[0]]), 'new tile is a 2 or a 4')
    cur = mine
  })
  assert.equal(Math.max(...cur), 8)
  assert.equal(cur[4], 4, 'the third 4 did not merge in the same swipe')
})

test('Safe Sweep: each step matches the real game (first tap cascade, the forced flag, safe squares, cleared board)', () => {
  const t = TUTORIALS.safesweep
  let g = SS.withMines(4, 4, [0, 5])
  let flagMode = false
  const shown = (g) => g.state.map((s, i) => (s === 'F' ? 'flag' : s === '.' ? 'hid' : `open${SS.adjacentMines(g, i) || ''}`))
  const mineShown = (cells) => cells.slice(0, 16).map((c) => (c.tone === 'flag' ? 'flag' : c.tone === 'hid' ? 'hid' : `open${c.v}`))
  let deduced = false
  tapSteps(t).forEach(([s, i]) => {
    tapList(s).forEach((tp, k) => {
      if (tp.cell === 16) { flagMode = !flagMode; return }
      if (flagMode) {
        // flagging must be forced: a revealed number touches exactly that many hidden squares, and this is one of them
        const forced = g.state.some((st, n) => st === 'R' && SS.adjacentMines(g, n) > 0 && SS.neighbors(g, n).filter((x) => g.state[x] === '.').length === SS.adjacentMines(g, n) && SS.neighbors(g, n).includes(tp.cell))
        assert.ok(forced && SS.isMine(g, tp.cell), 'the flagged square is forced and really a mine')
        deduced = true
        g = SS.toggleFlag(g, tp.cell)
      } else {
        if (SS.started(g) && g.state.some((x) => x === 'R')) {
          const safe = !SS.isMine(g, tp.cell)
          // a satisfied number next to it proves it is safe
          const proven = SS.neighbors(g, tp.cell).some((n) => g.state[n] === 'R' && SS.adjacentMines(g, n) > 0 && SS.neighbors(g, n).filter((x) => g.state[x] === 'F').length === SS.adjacentMines(g, n))
          assert.ok(safe && proven, `step ${i}: square ${tp.cell} is proven safe by a number with all its flags`)
        }
        g = SS.tap(g, tp.cell)
      }
      const done = k + 1
      assert.deepEqual(mineShown(boardAt(t, i, done).cells), shown(g), `step ${i} tap ${k}: the board matches the real game`)
    })
  })
  assert.ok(deduced)
  assert.equal(g.status, 'won')
})

test('Pixel Logic: clues are the real clues of the picture, the picture is the only solution, every tap is forced', () => {
  const t = TUTORIALS.pixellogic
  const [rows, cols] = NG.cluesFor(4, PX_SOL)
  const cell = (r, c) => t.board.cells[(r + 1) * 5 + c + 1]
  for (let k = 0; k < 4; k++) {
    assert.deepEqual([Number(t.board.cells[(k + 1) * 5].v)], rows[k], `row clue ${k}`)
    assert.deepEqual([Number(t.board.cells[k + 1].v)], cols[k], `column clue ${k}`)
  }
  assert.equal(NG.countSolutions(4, rows, cols), 1, 'exactly one solution')
  const filled = new Set()
  tapSteps(t).forEach(([s, i]) => {
    for (const tp of tapList(s)) {
      const r = Math.floor(tp.cell / 5) - 1, c = (tp.cell % 5) - 1
      assert.equal(PX_SOL[r * 4 + c], 1, `step ${i}: square ${r},${c} belongs to the picture`)
      // forced by a clue as long as its line
      assert.ok(rows[r][0] === 4 || cols[c][0] === 4, `step ${i}: a clue of 4 in a line of 4 forces it`)
      filled.add(r * 4 + c)
    }
  })
  assert.deepEqual([...filled].sort((a, b) => a - b), PX_SOL.map((v, i) => (v ? i : -1)).filter((i) => i >= 0))
  const fb = finalBoard(t)
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) assert.equal(fb.cells[(r + 1) * 5 + c + 1].tone === 'fill', PX_SOL[r * 4 + c] === 1)
  assert.ok(cell(0, 0))
})

test('Piece Pack: the real engine places the 3-bar in the gap, clears exactly one row, and the board after matches', () => {
  const t = TUTORIALS.piecepack
  const board = new Array(64).fill(0)
  t.board.cells.slice(0, 64).forEach((c, i) => { if (c.tone === 'blk') board[i] = 1 })
  const bar3 = PP.SHAPES.find((s) => s.name === 'bar3-h')
  const taps = tapList(t.steps[2])
  assert.equal(taps.length, 2)
  const target = taps[1].cell
  const r = Math.floor(target / 8)
  // the gap is exactly three wide, so the tapped square is its middle and the bar is placed at column target-1
  const c0 = (target % 8) - 1
  assert.ok(PP.fits(board, bar3, r, c0), 'the bar fits in the gap')
  assert.ok(![0, 1, 2, 3, 4, 5, 6, 7].some((c) => c >= c0 && c < c0 + 3 ? false : board[r * 8 + c] === 0), 'every other square of that row is already filled')
  const lines = PP.place(board, bar3, r, c0)
  assert.equal(lines, 1, 'one line clears')
  const after = boardAt(t, 2, true).cells.slice(0, 64).map((c) => (c.tone === 'blk' ? 1 : 0))
  assert.deepEqual(after, board.map((v) => (v ? 1 : 0)), 'our board equals the real board after the move')
  // no other row or column was close to full by accident
  const pre = new Array(64).fill(0); t.board.cells.slice(0, 64).forEach((c, i) => { if (c.tone === 'blk') pre[i] = 1 })
  for (let k = 0; k < 8; k++) { if (k !== r) assert.ok(pre.slice(k * 8, k * 8 + 8).some((v) => !v), `row ${k} is not full`) }
})

test('Crate Shift: the real engine accepts every tap as a move, ends solved, and four moves is the shortest solution', () => {
  const t = TUTORIALS.crateshift
  const w = 5, h = 3
  const cells = t.board.cells
  const level = {
    w, h,
    walls: cells.map((c) => c.tone === 'wall'),
    goals: cells.map((c) => c.tone === 'goal' || c.tone === 'done'),
    boxes: cells.map((c) => c.tone === 'crate' || c.tone === 'done'),
    player: cells.findIndex((c) => c.tone === 'player'),
  }
  const st = new CS.CrateShiftState(level)
  const par = CS.solve(level).length
  let at = level.player
  tapSteps(t).forEach(([s, i]) => {
    const target = tapList(s)[0].cell
    const d = [0, 1, 2, 3].find((dd) => CS.step(w, h, at, dd) === target)
    assert.notEqual(d, undefined, `step ${i}: the tapped square is next to the player`)
    assert.ok(st.move(d), `step ${i}: the real game accepts the move`)
    at = target
    const shown = boardAt(t, i, true).cells
    assert.equal(shown.findIndex((c) => c.tone === 'player'), st.player, `step ${i}: player square`)
    assert.deepEqual(shown.map((c, j) => (c.tone === 'crate' || c.tone === 'done' ? j : -1)).filter((j) => j >= 0), st.boxes.map((b, j) => (b ? j : -1)).filter((j) => j >= 0), `step ${i}: crate squares`)
  })
  assert.ok(st.solved())
  assert.equal(st.moves, par, 'the scripted solution is a shortest one')
  assert.equal(st.pushes, 3)
})

// ---------- batch 5: Conduit, Letter Balloons, Code Cracker, Riddles, Disc Tower, Tube Tint (checked against the games' own logic) ----------
import * as CO from '../../src/components/puzzles/spatial/engine/conduit.js'
import * as LB from '../../src/components/puzzles/word/lib/letterBalloonsLogic.js'
import * as CC from '../../src/components/puzzles/word/lib/codeCrackerLogic.js'
import * as TT from '../../src/components/puzzles/spatial/engine/tubetint.js'
import * as DT from '../../src/components/puzzles/classic/discTowerLogic.js'
import { isCorrect } from '../../src/components/puzzles/riddles/riddleMatcher.js'
import { MAX_STARS, stars as rdStars, recordResult } from '../../src/components/puzzles/riddles/riddlePack.js'

test('Conduit: every tap is the real quarter turn, power is exactly what the real flood says, and the end state solves the puzzle with the fewest taps', () => {
  const t = TUTORIALS.conduit
  const maskOf = (c) => Number(Object.keys(PIPE).find((m) => PIPE[m] === c.v))
  const masks = (cells) => cells.map(maskOf)
  const toneOk = (cells) => {
    const on = CO.powered(3, 0, masks(cells))
    cells.forEach((c, i) => {
      const lamp = i !== 0 && [1, 2, 4, 8].includes(maskOf(c))
      const expected = i === 0 ? 'src' : lamp ? (on[i] ? 'lampon' : 'lamp') : on[i] ? 'pwr' : 'pipe'
      assert.equal(c.tone, expected, `tile ${i} shows the real power state`)
    })
  }
  assert.deepEqual(masks(t.board.cells), CONDUIT_START)
  assert.ok(!CO.isSolved(3, 0, CONDUIT_START), 'starts unsolved')
  toneOk(t.board.cells)
  const cur = CONDUIT_START.slice()
  const taps = []
  tapSteps(t).forEach(([s, i]) => {
    tapList(s).forEach((tp, k) => {
      cur[tp.cell] = CO.rotCW(cur[tp.cell]); taps.push(tp.cell)
      const shown = boardAt(t, i, k + 1).cells
      assert.deepEqual(masks(shown), cur, `step ${i} tap ${k}: the tile turned a quarter turn clockwise`)
      toneOk(shown)
    })
  })
  assert.ok(CO.isSolved(3, 0, cur), 'solved at the end')
  const fewest = CONDUIT_START.reduce((n, m, i) => n + CO.tapsToReach(m, cur[i]), 0)
  assert.equal(taps.length, fewest, 'no wasted taps')
})

test('Letter Balloons: every guess matches the real game (hit fills the word, miss pops one balloon) and the word is solved', () => {
  const t = TUTORIALS.letterballoons
  assert.ok(LB.CATEGORIES.Animals.includes(LB_WORD.toLowerCase()), 'the word is a real Animals word')
  let g = LB.newGame(LB_WORD.toLowerCase(), 'Animals', 8)
  const shown = (cells) => ({
    balloons: cells.slice(0, 8).filter((c) => c.tone === 'bal').length,
    leftmost: cells.slice(0, 8).findIndex((c) => c.tone !== 'bal') === -1 ? 8 : cells.slice(0, 8).findIndex((c) => c.tone !== 'bal'),
    word: cells.slice(8, 13).map((c) => (c.tone === 'typed' ? c.v.toLowerCase() : null)),
    keys: Object.fromEntries(cells.slice(16, 42).filter((c) => c.tone === 'hit' || c.tone === 'miss').map((c) => [c.v.toLowerCase(), c.tone])),
  })
  tapSteps(t).forEach(([s, i]) => {
    tapList(s).forEach((tp, k) => {
      const ch = String.fromCharCode(65 + tp.cell - 16).toLowerCase()
      g = LB.guess(g, ch)
      const v = shown(boardAt(t, i, k + 1).cells)
      assert.equal(v.balloons, LB.livesLeft(g), `guess ${ch}: balloons left`)
      assert.equal(v.leftmost, LB.livesLeft(g), `guess ${ch}: popped balloons are the ones on the right`)
      assert.deepEqual(v.word, LB.maskedLetters(g), `guess ${ch}: letters shown`)
      assert.deepEqual(v.keys, Object.fromEntries(g.guessed.map((c) => [c, LB_WORD.toLowerCase().includes(c) ? 'hit' : 'miss'])), `guess ${ch}: key colours`)
    })
  })
  assert.ok(LB.isWon(g))
  assert.equal(LB.livesLeft(g), 7)
  assert.equal(LB.score(g), 50 + 7 * 10)
})

test('Code Cracker (guided): every press replays against the real game rules, the third guess agrees with every clue and cracks the code', () => {
  const t = TUTORIALS.codecracker
  assert.equal(t.guided, true)
  assert.deepEqual(CC_SYMBOLS, CC.COLOR_SYMBOLS, 'same symbol per colour as the game')
  assert.deepEqual(CC_SECRET, [1, 0, 3, 4])
  assert.equal(PRACTICE.tries, CC.config('medium').maxTries)
  assert.equal(PRACTICE.positions, CC.config('medium').positions)
  assert.equal(PRACTICE.colors, CC.config('medium').colors)
  const history = []
  let seen = 0
  t.steps.forEach((s, i) => {
    if (!actionsOf(s).length) return
    const r = seen++
    const ids = actionsOf(s).map((a) => a.id)
    assert.deepEqual(ids, [...CC_GUESSES[r].map((c) => `pick:${c}`), 'check'], `step ${i}: the presses are the guess, then Check`)
    // half way through: the pegs tapped so far are on the practice row, nothing is scored yet
    const half = stateAt(t, i, 2)
    assert.deepEqual(half.current.slice(0, 2), CC_GUESSES[r].slice(0, 2))
    assert.equal(half.guesses.length, r)
    const done = stateAt(t, i, ids.length)
    assert.equal(done.guesses.length, r + 1)
    assert.deepEqual(done.guesses[r].pegs, CC_GUESSES[r])
    const fb = CC.feedback(CC_SECRET, CC_GUESSES[r])
    assert.deepEqual(done.guesses[r].fb, fb, `guess ${r + 1}: clue dots are the real feedback`)
    if (r === 2) assert.ok(CC.consistent(CC_GUESSES[2], history), 'the winning guess agrees with every earlier clue')
    history.push([CC_GUESSES[r], fb])
  })
  assert.equal(seen, 3)
  assert.ok(isCracked(stateAt(t, last(t), 0)), 'cracked by the last step')
  assert.ok(!isCracked(stateAt(t, 3, 5)), 'not cracked after guess 2')
  assert.deepEqual(CC.feedback(CC_SECRET, CC_GUESSES[0]), { exact: 0, misplaced: 3 })
  assert.deepEqual(CC.feedback(CC_SECRET, CC_GUESSES[1]), { exact: 2, misplaced: 2 })
  assert.deepEqual(CC.feedback(CC_SECRET, CC_GUESSES[2]), { exact: 4, misplaced: 0 })
  // the numbers the text quotes are the real ones
  const text = t.steps.map((s) => s.say)
  assert.match(text[2], /3 white dots and 1 empty ring/)
  assert.match(text[4], /2 black dots and 2 white dots/)
  assert.match(text[5], /4 black dots/)
  assert.match(text[0], /10 tries/)
  // after two guesses a handful of codes remain and the secret is one of them (a sensible third guess exists)
  const left = []
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++) for (let d = 0; d < 6; d++) if (CC.consistent([a, b, c, d], history.slice(0, 2))) left.push([a, b, c, d].join(''))
  assert.ok(left.includes(CC_SECRET.join('')) && left.length <= 4, 'few codes remain after two guesses')
})

test('Code Cracker (guided): nothing is described by colour alone, and the highlight, the label and the text name the same control', () => {
  const t = TUTORIALS.codecracker
  const names = CC.COLOR_NAMES
  const sym = CC.COLOR_SYMBOLS
  t.steps.forEach((s, i) => {
    // every colour name in a text or label is followed by its own shape
    for (const m of [s.say, s.ok || '', ...actionsOf(s).map((a) => a.label)].join(' ').matchAll(new RegExp(`(${names.join('|')})(?! ${'[^ ]'})`, 'g'))) {
      assert.fail(`step ${i}: "${m[0]}" is named without its shape`)
    }
    for (const a of actionsOf(s)) {
      if (!a.id.startsWith('pick:')) continue
      const c = Number(a.id.slice(5))
      assert.equal(a.label, `Tap this ${names[c]} ${sym[c]} peg`, 'the label names the pressed colour and shape')
      assert.ok(s.say.includes(`${names[c]} ${sym[c]}`), `step ${i}: the text names ${names[c]} ${sym[c]}`)
    }
    if (actionsOf(s).length) assert.equal(actionsOf(s).at(-1).label, 'Now press Check')
  })
  for (const [i, n] of names.entries()) assert.ok(t.steps[0].say.includes(`${n} ${sym[i]}`), `step 1 introduces ${n} ${sym[i]}`)
  assert.match(t.steps[0].say, /own shape/)
  // the clue legend uses the game's words for the dots
  assert.match(t.steps[2].say, /black dot = right peg, right place/)
  assert.match(t.steps[2].say, /white dot = right peg, wrong place/)
  assert.match(t.steps[2].say, /empty ring = peg not in the code/)
})

test('guided flow: Next is off while a press is pending, only the lit control counts, the last press unlocks Next, the last step is an explanation', () => {
  const t = TUTORIALS.codecracker
  assert.deepEqual(validateTutorial(t), [])
  assert.equal(t.steps.length, 6)
  // explaining step: the highlight is Next
  assert.deepEqual(targetAt(t, 0, 0), { kind: 'next', label: 'Press Next' })
  assert.equal(guidedCanAdvance(t, 0, 0), true)
  // doing step: the lit control is the next one in the list, Next is off
  assert.deepEqual(targetAt(t, 1, 0), { kind: 'action', id: 'pick:0', label: 'Tap this Red \u25CF peg' })
  assert.equal(guidedCanAdvance(t, 1, 0), false)
  assert.equal(actResult(t, 1, 0, 'pick:0'), 'done')
  assert.equal(actResult(t, 1, 0, 'pick:5'), 'wrong')
  assert.equal(actResult(t, 1, 0, 'check'), 'wrong')
  assert.equal(actResult(t, 0, 0, 'pick:0'), 'ignore', 'pressing the board on an explaining step does nothing')
  assert.equal(actResult(t, 1, 5, 'pick:0'), 'ignore', 'nothing is pressable once the step is done')
  assert.deepEqual(targetAt(t, 1, 4), { kind: 'action', id: 'check', label: 'Now press Check' })
  assert.equal(guidedCanAdvance(t, 1, 4), false)
  assert.equal(guidedCanAdvance(t, 1, 5), true)
  assert.equal(targetAt(t, 1, 5).kind, 'wait')
  // exactly one thing is lit at every moment of every step
  t.steps.forEach((s, i) => {
    for (let p = 0; p <= actionsOf(s).length; p++) assert.ok(['next', 'action', 'wait'].includes(targetAt(t, i, p).kind))
  })
  // the last step explains and its highlight is Play now
  assert.equal(actionsOf(t.steps[last(t)]).length, 0)
  assert.equal(targetAt(t, last(t), 0).label, 'Press Play now')
  assert.equal(isLastStep(t, last(t)), true)
  // validator catches broken data
  const bad = { ...t, steps: t.steps.map((st, i) => (i === 1 ? { ...st, do: [{ id: 'pick:9', label: 'x' }, ...st.do.slice(1)] } : st)) }
  assert.ok(validateTutorial(bad).some((p) => /changes nothing/.test(p)))
  const bad2 = { ...t, steps: [...t.steps.slice(0, 5), { say: 'x', do: [{ id: 'check', label: 'y' }] }] }
  assert.ok(validateTutorial(bad2).some((p) => /last step/.test(p)))
})

test('Riddles: stars follow the real rule (one per hint, never below one), the answer is accepted by the real matcher, the streak grows by one', () => {
  const t = TUTORIALS.riddles
  assert.equal(MAX_STARS, 3)
  const starCount = (cells) => cells.slice(0, 3).filter((c) => c.v === '★').length
  assert.equal(starCount(t.board.cells), rdStars(0))
  const hint = t.steps.findIndex((s) => s.tap && s.tap.cell === 10 && /Hint 1/.test(s.tap.ok || ''))
  assert.ok(hint > 0)
  assert.equal(starCount(boardAt(t, hint, true).cells), rdStars(1), 'one hint costs one star')
  assert.equal(rdStars(3), 1, 'never below one star')
  const typed = tapSteps(t).find(([s]) => tapList(s).length === 5)
  const word = boardAt(t, typed[1], true).cells.slice(5, 10).map((c) => c.v).join('')
  assert.equal(word, RD_ANSWER)
  assert.ok(isCorrect(word.toLowerCase(), { answer: RD_ANSWER.toLowerCase() }), 'the real matcher accepts it')
  const store = { m: {}, getString(k) { return this.m[k] ?? null }, putString(k, v) { this.m[k] = v } }
  const after = recordResult(store, true)
  const fb = finalBoard(t)
  assert.equal(fb.cells[4].v, String(after.streak), 'the streak shows what the real rule gives')
  assert.equal(recordResult(store, false).streak, 0, 'a skip or reveal resets it')
  assert.equal(starCount(fb.cells), 2)
})

test('Disc Tower: every pair of taps is a legal move in the real rules, ends solved in the minimum number of moves', () => {
  const t = TUTORIALS.disctower
  let g = DT.newGame(2)
  const pegsOf = (cells) => [0, 1, 2].map((p) => [2, 1, 0].map((row) => cells[row * 3 + p]).filter((c) => c.tone === 'd1' || c.tone === 'd2').map((c) => (c.tone === 'd1' ? 1 : 2)))
  assert.deepEqual(pegsOf(t.board.cells), g.pegs, 'start position')
  tapSteps(t).forEach(([s, i]) => {
    const list = tapList(s)
    assert.equal(list.length, 2)
    const from = list[0].cell - 6, to = list[1].cell - 6
    assert.ok(DT.canMove(g, from, to), `step ${i}: the move is legal`)
    g = DT.move(g, from, to)
    assert.deepEqual(pegsOf(boardAt(t, i, true).cells), g.pegs, `step ${i}: board equals the real position`)
  })
  assert.ok(DT.isSolved(g))
  assert.equal(g.moves, DT.parFor(2))
  assert.equal(DT.parFor(3), 7)
  assert.equal(DT.parFor(4), 15)
})

test('Tube Tint: each pour is legal in the real engine and moves the real number of layers; the last position is solved', () => {
  const t = TUTORIALS.tubetint
  const fromCells = (cells) => [0, 1, 2].map((col) => [3, 2, 1, 0].map((row) => cells[row * 3 + col]).filter((c) => c.tone === 't0' || c.tone === 't1').map((c) => (c.tone === 't0' ? 0 : 1)))
  let tubes = TT_STEPS[0].tubes.map((x) => x.slice())
  assert.deepEqual(fromCells(t.board.cells), tubes, 'start position')
  tapSteps(t).forEach(([s, i], k) => {
    const [a, b] = tapList(s)
    const from = a.cell - 9, to = b.cell - 9
    assert.ok(TT.canPour(tubes, from, to), `step ${i}: legal pour`)
    const n = TT.pour(tubes, from, to)
    assert.equal(n, 2, 'two layers move together')
    assert.deepEqual(fromCells(boardAt(t, i, true).cells), tubes, `step ${i}: board equals the real tubes`)
    assert.deepEqual(tubes, TT_STEPS[k].after)
  })
  assert.ok(TT.isSolved(tubes))
  assert.ok(TT.solve(TT_STEPS[0].tubes.map((x) => x.slice())).length >= 3, 'no shorter solution than ours was found by the solver')
})

test('every game in the play catalog has a tutorial; any other tutorial is for a signed-in app game and keyed by its PuzzleRenderer key', async () => {
  const { readFileSync } = await import('node:fs')
  const catalog = JSON.parse(readFileSync(new URL('../../../shared/playCatalog.json', import.meta.url), 'utf8'))
  const slugs = catalog.games.map((g) => g.slug).sort()
  for (const slug of slugs) assert.ok(TUTORIALS[slug], `${slug} has a tutorial`)
  for (const [slug, tut] of Object.entries(TUTORIALS)) assert.equal(tut.slug, slug, `${slug}: key and slug agree`)
  // The extra tutorials are checked against the real renderer keys in tutorialSurfaces.test.mjs.
})
