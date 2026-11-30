// Guided tutorials for the public /play pages. A tutorial is data: a small sample board and a list of steps.
// A step either just explains, or asks the learner to tap one highlighted cell. A tap applies the step's `set`
// patch (cell changes) so the board shows what the rule does. No game rules live here: every state is scripted.
//
// Board: { rows, cols, cells: [{ v, tone, cage, label }], signsH?: [[glyph]], signsV?: [[glyph]] }
// Step:  { say, focus?: number[], tap?: { cell, set: { [cellIndex]: patch }, ok?: string } }

export function cellCount(board) {
  return board.rows * board.cols
}

function applyPatch(cells, set) {
  const next = cells.slice()
  for (const [idx, patch] of Object.entries(set || {})) next[Number(idx)] = { ...next[Number(idx)], ...patch }
  return next
}

/** The board shown at a step. `tapped` says whether the learner has done this step's tap. */
export function boardAt(tutorial, stepIndex, tapped) {
  let cells = tutorial.board.cells.map((c) => ({ ...c }))
  for (let i = 0; i < stepIndex; i++) {
    const t = tutorial.steps[i].tap
    if (t) cells = applyPatch(cells, t.set)
  }
  const cur = tutorial.steps[stepIndex]
  if (tapped && cur && cur.tap) cells = applyPatch(cells, cur.tap.set)
  return { ...tutorial.board, cells }
}

/** What happens when a cell is tapped at the current step: 'done' (the right cell), 'wrong' (another cell) or 'ignore'. */
export function tapResult(tutorial, stepIndex, tapped, cell) {
  const step = tutorial.steps[stepIndex]
  if (!step || !step.tap || tapped) return 'ignore'
  return cell === step.tap.cell ? 'done' : 'wrong'
}

/** Next is allowed once any required tap has been made. */
export function canAdvance(tutorial, stepIndex, tapped) {
  const step = tutorial.steps[stepIndex]
  return !step.tap || tapped
}

export function isLastStep(tutorial, stepIndex) {
  return stepIndex >= tutorial.steps.length - 1
}

/** Cells that should pulse at a step: the tap target while a tap is pending, otherwise the step's own focus list. */
export function focusCells(tutorial, stepIndex, tapped) {
  const step = tutorial.steps[stepIndex]
  if (step.tap && !tapped) return [step.tap.cell]
  return step.focus || []
}

/** Structural checks used by the tests: every index in range, every tap target exists, text present. */
export function validateTutorial(t) {
  const problems = []
  const n = cellCount(t.board)
  if (!t.slug || !t.title) problems.push('slug and title are required')
  if (t.board.cells.length !== n) problems.push(`board has ${t.board.cells.length} cells, expected ${n}`)
  if (!Array.isArray(t.steps) || t.steps.length < 3) problems.push('needs at least 3 steps')
  const inRange = (i) => Number.isInteger(i) && i >= 0 && i < n
  t.steps.forEach((s, i) => {
    if (!s.say || !s.say.trim()) problems.push(`step ${i}: no text`)
    for (const f of s.focus || []) if (!inRange(f)) problems.push(`step ${i}: focus ${f} out of range`)
    if (s.tap) {
      if (!inRange(s.tap.cell)) problems.push(`step ${i}: tap cell out of range`)
      for (const k of Object.keys(s.tap.set || {})) if (!inRange(Number(k))) problems.push(`step ${i}: set index ${k} out of range`)
      if (!s.tap.set || Object.keys(s.tap.set).length === 0) problems.push(`step ${i}: tap changes nothing`)
    }
  })
  const last = t.steps[t.steps.length - 1]
  if (last && last.tap) problems.push('the last step should be a summary, not a tap')
  const { signsH, signsV, rows, cols } = t.board
  if (signsH && (signsH.length !== rows || signsH.some((r) => r.length !== cols - 1))) problems.push('signsH shape mismatch')
  if (signsV && (signsV.length !== rows - 1 || signsV.some((r) => r.length !== cols))) problems.push('signsV shape mismatch')
  return problems
}
