import { validateGuided } from './guidedLogic.js'
// Guided tutorials for the public /play pages. A tutorial is data: a small sample board and a list of steps.
// A step either just explains, or asks the learner to tap highlighted cells. Each tap applies a patch (cell changes)
// so the board shows what the rule does. No game rules live here: every state is scripted and the tests check the
// scripted finish against the real rules.
//
// Board: { kind, rows, cols, cells: [{ v, tone, cage, label }], extra?, signsH?, signsV?, walls? }
//   extra = number of cells after the rows*cols grid cells (for example a Submit button).
// Step:  { say, focus?: number[], apply?: patch, explain?: true, pointer?: string | string[],
//          tap?:  { cell, set, ok?, pointer? }                         // one tap
//          taps?: { list: [{ cell, set?, pointer? }], ok?, word? } }   // several taps in order; word: spell the tapped letters
// A patch is { [cellIndex]: partialCell }.
//
// The highlight rule (every tutorial, see README): at each moment exactly ONE control is lit, with a pointer label.
//   - a tap step: the next cell to tap (label: the tap's `pointer`, else the step's `pointer` (a string for the first tap, or one
//     string per tap), else a default made from the board: "Tap RED", "Press Submit", "Tap row 2, column 3").
//   - any other step, or a tap step once all its taps are done: the Next button ("Press Next", "Press Play now").
// `focus` on a step that is not asking for a tap is a "look here" region: those cells stay bright, the rest of the board is dimmed,
// and nothing pulses. `explain: true` declares a step explanation-only (it must have no taps).

export function cellCount(board) {
  return board.rows * board.cols + (board.extra || 0)
}

function applyPatch(cells, set) {
  const next = cells.slice()
  for (const [idx, patch] of Object.entries(set || {})) next[Number(idx)] = { ...next[Number(idx)], ...patch }
  return next
}

/** The taps a step asks for, in order: [] for an explaining step. */
export function tapList(step) {
  if (!step) return []
  if (step.taps) return step.taps.list
  if (step.tap) return [{ cell: step.tap.cell, set: step.tap.set }]
  return []
}

/** The feedback text shown once every tap of the step is done. */
export function okText(step) {
  if (!step) return undefined
  return step.taps ? step.taps.ok : step.tap ? step.tap.ok : undefined
}

/** Progress is the number of taps done in the current step. A boolean is accepted: true means all, false means none. */
export function progressOf(step, progress) {
  const n = tapList(step).length
  if (progress === true) return n
  if (!progress) return 0
  return Math.min(Number(progress), n)
}

/** The board shown at a step with `progress` taps done in it. */
export function boardAt(tutorial, stepIndex, progress) {
  let cells = tutorial.board.cells.map((c) => ({ ...c }))
  let prompt = tutorial.board.prompt
  let caption = tutorial.board.caption
  for (let i = 0; i <= stepIndex && i < tutorial.steps.length; i++) {
    const st = tutorial.steps[i]
    if (st.prompt !== undefined) prompt = st.prompt // quiz boards: a step can show a different question or symbol
    if (st.caption !== undefined) caption = st.caption
    if (st.apply) cells = applyPatch(cells, st.apply)
    const list = tapList(st)
    const done = i < stepIndex ? list.length : progressOf(st, progress)
    for (let k = 0; k < done; k++) cells = applyPatch(cells, list[k].set)
  }
  return prompt === undefined && caption === undefined ? { ...tutorial.board, cells } : { ...tutorial.board, cells, prompt, caption }
}

/** What a tap does at the current step: 'done' (the expected cell), 'wrong' (another cell) or 'ignore'. */
export function tapResult(tutorial, stepIndex, progress, cell) {
  const step = tutorial.steps[stepIndex]
  const list = tapList(step)
  const p = progressOf(step, progress)
  if (!list.length || p >= list.length) return 'ignore'
  return cell === list[p].cell ? 'done' : 'wrong'
}

export function canAdvance(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  return progressOf(step, progress) >= tapList(step).length
}

export function isLastStep(tutorial, stepIndex) {
  return stepIndex >= tutorial.steps.length - 1
}

/** Cells that should pulse: the next tap target while taps are pending, otherwise the step's own focus list. */
export function focusCells(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  const list = tapList(step)
  const p = progressOf(step, progress)
  if (list.length && p < list.length) return [list[p].cell]
  return step.focus || []
}

const plainLabel = (v) => String(v == null ? '' : v).replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()

/** The pointer label when the data names none: made from the board cell. */
export function defaultPointer(board, cell) {
  const c = board.cells[cell] || {}
  const n = board.rows * board.cols
  const v = plainLabel(c.v)
  if (cell >= n || c.tone === 'action') return v ? `Press ${v}` : 'Press this button'
  if (c.tone === 'field') return 'Tap the answer box'
  if (v && v.length <= 14 && /^[A-Za-z0-9 .'?-]+$/.test(v)) return `Tap ${v}`
  if (board.rows > 1 && board.cols > 1) return `Tap row ${Math.floor(cell / board.cols) + 1}, column ${(cell % board.cols) + 1}`
  return 'Tap this square'
}

/** The pointer label for tap number `k` (0-based) of a step. */
export function pointerLabel(tutorial, stepIndex, k) {
  const step = tutorial.steps[stepIndex]
  const list = tapList(step)
  if (!list[k]) return ''
  if (list[k].pointer) return list[k].pointer
  if (step.tap && step.tap.pointer) return step.tap.pointer
  const sp = step.pointer
  if (typeof sp === 'string') return sp // one label for every tap of the step
  if (Array.isArray(sp) && sp[k]) return sp[k]
  return defaultPointer(boardAt(tutorial, stepIndex, k), list[k].cell) // the board as it is when this tap comes (a button's label can change)
}

/**
 * The one control to press now: { kind: 'cell', cell, label } while a tap is pending, otherwise { kind: 'next', label }.
 * The same rule for every tutorial: there is always exactly one.
 */
export function targetAt(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  const list = tapList(step)
  const p = progressOf(step, progress)
  if (p < list.length) return { kind: 'cell', cell: list[p].cell, label: pointerLabel(tutorial, stepIndex, p) }
  return { kind: 'next', label: step.nextLabel || (isLastStep(tutorial, stepIndex) ? 'Press Play now' : 'Press Next') }
}

/** Cells kept bright on a step that is not asking for a tap (the rest of the board is dimmed); [] means the whole board is bright. */
export function lookCells(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  if (progressOf(step, progress) < tapList(step).length) return []
  return step.focus || []
}

/** For word steps: the letters tapped so far, joined. */
export function builtWord(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  if (!step || !step.taps || !step.taps.word) return ''
  const list = step.taps.list
  const p = progressOf(step, progress)
  return list.slice(0, p).map((t) => tutorial.board.cells[t.cell].v).join('')
}

/** Structural checks used by the tests: every index in range, every tap target exists, text present. */
export function validateTutorial(t) {
  if (t.guided) return validateGuided(t)
  const problems = []
  const n = cellCount(t.board)
  if (!t.slug || !t.title) problems.push('slug and title are required')
  if (t.board.cells.length !== n) problems.push(`board has ${t.board.cells.length} cells, expected ${n}`)
  if (!Array.isArray(t.steps) || t.steps.length < 3) problems.push('needs at least 3 steps')
  const inRange = (i) => Number.isInteger(i) && i >= 0 && i < n
  const checkPatch = (set, where) => {
    for (const k of Object.keys(set || {})) if (!inRange(Number(k))) problems.push(`${where}: set index ${k} out of range`)
  }
  t.steps.forEach((s, i) => {
    if (!s.say || !s.say.trim()) problems.push(`step ${i}: no text`)
    for (const f of s.focus || []) if (!inRange(f)) problems.push(`step ${i}: focus ${f} out of range`)
    checkPatch(s.apply, `step ${i} apply`)
    if (s.tap && s.taps) problems.push(`step ${i}: use tap or taps, not both`)
    if (s.explain && (s.tap || s.taps)) problems.push(`step ${i}: an explain step cannot ask for taps`)
    if (Array.isArray(s.pointer) && s.pointer.length !== tapList(s).length) problems.push(`step ${i}: pointer list needs one label per tap`)
    if (s.pointer !== undefined && !tapList(s).length) problems.push(`step ${i}: pointer on a step without taps`)
    const list = tapList(s)
    if (s.tap || s.taps) {
      if (!list.length) problems.push(`step ${i}: taps is empty`)
      list.forEach((tp, k) => {
        if (!inRange(tp.cell)) problems.push(`step ${i}: tap ${k} cell out of range`)
        checkPatch(tp.set, `step ${i} tap ${k}`)
        if (!tp.set || Object.keys(tp.set).length === 0) problems.push(`step ${i}: tap ${k} changes nothing`)
      })
    }
  })
  const last = t.steps[t.steps.length - 1]
  if (last && tapList(last).length) problems.push('the last step should be a summary, not a tap')
  const { signsH, signsV, rows, cols } = t.board
  if (signsH && (signsH.length !== rows || signsH.some((r) => r.length !== cols - 1))) problems.push('signsH shape mismatch')
  if (signsV && (signsV.length !== rows - 1 || signsV.some((r) => r.length !== cols))) problems.push('signsV shape mismatch')
  for (const w of t.board.walls || []) if (!inRange(w[0]) || !inRange(w[1])) problems.push(`wall ${w} out of range`)
  return problems
}
