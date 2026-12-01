// Guided tutorials: the learner plays a small practice game, one highlighted control at a time.
// A guided tutorial is { slug, title, guided: true, stage, model: { init, reduce }, steps }.
// A step is either a READ step (explains; the one highlighted control is Next) or a DO step
// (`do: [{ id, label }]`, the controls to use in order; the one highlighted control is the next one in the list, Next is
// switched off until they are all done, and the tutorial moves on by itself a moment after the last one).
// Optional `look: [region]` on a step names the parts of the practice board to keep bright; the stage dims the rest.
// All state is scripted through `model.reduce`, so the tests can replay a tutorial against the game's real rules.

export const actionsOf = (step) => (step && step.do) || []
export const isDoStep = (step) => actionsOf(step).length > 0

export function progressOf(step, progress) {
  const n = actionsOf(step).length
  return Math.max(0, Math.min(Number(progress) || 0, n))
}

/** The practice state shown at a step with `progress` actions done in it. */
export function stateAt(tutorial, stepIndex, progress) {
  let s = tutorial.model.init()
  tutorial.steps.forEach((st, i) => {
    if (i > stepIndex) return
    const list = actionsOf(st)
    const done = i < stepIndex ? list.length : progressOf(st, progress)
    for (let k = 0; k < done; k++) s = tutorial.model.reduce(s, list[k].id)
  })
  return s
}

/** The one thing to press now: { kind: 'next'|'action'|'wait', id?, label }. */
export function targetAt(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  const list = actionsOf(step)
  const p = progressOf(step, progress)
  if (!list.length) return { kind: 'next', label: step.nextLabel || (stepIndex >= tutorial.steps.length - 1 ? 'Press Play now' : 'Press Next') }
  if (p < list.length) return { kind: 'action', id: list[p].id, label: list[p].label }
  return { kind: 'wait', label: '' }
}

/** What pressing a practice control does now: 'done' (the highlighted one), 'wrong' (another one) or 'ignore'. */
export function actResult(tutorial, stepIndex, progress, id) {
  const t = targetAt(tutorial, stepIndex, progress)
  if (t.kind !== 'action') return 'ignore'
  return id === t.id ? 'done' : 'wrong'
}

/** Next is pressable on read steps, and on do steps once every control is done. */
export function canAdvance(tutorial, stepIndex, progress) {
  const step = tutorial.steps[stepIndex]
  return progressOf(step, progress) >= actionsOf(step).length
}

export const isLastStep = (tutorial, stepIndex) => stepIndex >= tutorial.steps.length - 1

export function validateGuided(t) {
  const problems = []
  if (!t.slug || !t.title) problems.push('slug and title are required')
  if (!t.stage) problems.push('a guided tutorial names its stage')
  if (!t.model || typeof t.model.init !== 'function' || typeof t.model.reduce !== 'function') problems.push('a guided tutorial needs model.init and model.reduce')
  if (!Array.isArray(t.steps) || t.steps.length < 3) problems.push('needs at least 3 steps')
  if (problems.length) return problems
  t.steps.forEach((s, i) => {
    if (!s.say || !s.say.trim()) problems.push(`step ${i}: no text`)
    let state = stateAt(t, i, 0)
    actionsOf(s).forEach((a, k) => {
      if (!a.id || !a.label || !a.label.trim()) problems.push(`step ${i}: action ${k} needs an id and a label`)
      const next = t.model.reduce(state, a.id)
      if (next === state) problems.push(`step ${i}: action ${k} (${a.id}) changes nothing`)
      state = next
    })
  })
  const last = t.steps[t.steps.length - 1]
  if (last && actionsOf(last).length) problems.push('the last step should explain, not ask for an action')
  return problems
}
