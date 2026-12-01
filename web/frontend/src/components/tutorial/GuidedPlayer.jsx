import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { pauseForTutorial } from '../../utils/tutorialPause.js'
import { actionsOf, actResult, canAdvance, isDoStep, isLastStep, progressOf, stateAt, targetAt } from './guidedLogic.js'
import { Pointer, RichText } from './GuidedParts.jsx'
import CrackerStage from './CrackerStage.jsx'
import ContextStage from './ContextStage.jsx'
import LinkupStage from './LinkupStage.jsx'

// A guided tutorial names its practice board; a new game adds its stage here.
const STAGES = { codecracker: CrackerStage, contextswitch: ContextStage, linkup: LinkupStage }
// How long the confirmation stays on screen before the tutorial moves on by itself after the last control of a step.
export const AUTO_ADVANCE_MS = 1700

/**
 * Guided tutorial: a practice game with exactly one highlighted control at a time (see guidedLogic.js).
 *  - explaining step: the highlighted control is Next
 *  - doing step: the highlighted control is the next one to press on the practice board, Next is off until they are done,
 *    and the tutorial moves on by itself after the last one, with a confirmation line.
 * onClose(completed) is called when the player closes it; completed is true only on the last step.
 */
export default function GuidedPlayer({ tutorial, onClose }) {
  const [step, setStep] = useState(0)
  const [progress, setProgress] = useState(0)
  const [nudge, setNudge] = useState('')
  const s = tutorial.steps[step]
  const total = actionsOf(s).length
  const done = progressOf(s, progress)
  const target = targetAt(tutorial, step, progress)
  const state = stateAt(tutorial, step, progress)
  const last = isLastStep(tutorial, step)
  const finished = total > 0 && done >= total
  const Stage = STAGES[tutorial.stage]

  const dialog = useRef(null)
  const nextBtn = useRef(null)
  // While open, the game underneath is paused: its clocks stop and its reported duration leaves this time out.
  useEffect(() => pauseForTutorial(), [])
  // Keys belong to the tutorial while it is open (same rule as the classic player): the game below never sees them.
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.stopPropagation()
      if (e.key === 'Escape') { onClose(last); return }
      if (e.key !== 'Tab' || !dialog.current) return
      const items = [...dialog.current.querySelectorAll('button:not([disabled]):not([inert] *)')]
      if (!items.length) return
      const i = items.indexOf(document.activeElement)
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === -1 || i === items.length - 1 ? 0 : i + 1)
      e.preventDefault()
      items[next].focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, last])

  // Keyboard focus follows the highlight: the lit control on the board, or Next.
  useEffect(() => {
    const lit = dialog.current?.querySelector('[data-guided-target] button')
    if (target.kind === 'action' && lit) { lit.focus({ preventScroll: true }); lit.scrollIntoView?.({ block: 'nearest' }) } // the lit control must be on screen (and out from under the card)
    else if (target.kind === 'next') nextBtn.current?.focus({ preventScroll: true })
  }, [step, done]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (n) => { setStep(n); setProgress(0); setNudge('') }
  // After the last control of a doing step the tutorial moves on by itself (the timer is cancelled by Back, Close or any other change).
  useEffect(() => {
    if (!finished || last) return undefined
    const id = setTimeout(() => { setStep(step + 1); setProgress(0); setNudge('') }, AUTO_ADVANCE_MS)
    return () => clearTimeout(id)
  }, [finished, last, step])

  const onAct = (id) => {
    const res = actResult(tutorial, step, progress, id)
    if (res === 'done') { setProgress(done + 1); setNudge('') }
    else if (res === 'wrong') setNudge(`That one is not lit. ${target.label}.`)
  }
  const showMe = () => { setProgress(total); setNudge('') }
  const btn = 'inline-flex items-center justify-center rounded-xl px-4 min-h-[44px] font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white'
  const ghost = `${btn} border border-white/30 bg-transparent text-white/90 hover:bg-white/10`

  return createPortal(
    <div className="fixed inset-0 z-50 bg-gray-950/95 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`How to play ${tutorial.title}`}>
      <div ref={dialog} className="mx-auto flex h-full w-full max-w-lg flex-col text-white" data-tutorial={tutorial.slug} data-guided="true">
        <div className="flex items-center justify-between gap-3 px-4 pt-3">
          <h2 className="text-lg font-bold">How to play {tutorial.title}</h2>
          <button type="button" onClick={() => onClose(last)} className={`${ghost} !min-h-[36px] px-3`} aria-label="Close tutorial">Close</button>
        </div>
        <div className="flex flex-1 flex-col overflow-y-auto px-3 py-2">
          <div className="m-auto w-full">
            <Stage state={state} step={s} target={target} onAct={onAct} />
          </div>
        </div>
        <section className="space-y-2 rounded-t-2xl border border-b-0 border-white/20 bg-gray-900 p-4" aria-label={`Step ${step + 1} of ${tutorial.steps.length}`}>
          <div className="flex items-center justify-between text-xs text-white/80">
            <span>Step {step + 1} of {tutorial.steps.length}</span>
            {total > 1 && !finished ? <span data-testid="tutorial-count">Action {done + 1} of {total}</span> : null}
            <span className="flex gap-1" aria-hidden="true">
              {tutorial.steps.map((_, i) => <span key={i} className={`h-1.5 w-4 rounded-full ${i <= step ? 'bg-purple-400' : 'bg-white/20'}`} />)}
            </span>
          </div>
          <div className="min-h-[112px] space-y-1.5" aria-live="polite">
            <p className="text-[15px] leading-snug text-white" data-testid="tutorial-say"><RichText text={s.say} /></p>
            {finished && s.ok ? <p className="text-sm font-semibold text-green-300" data-testid="tutorial-ok">{s.ok}{last ? '' : ' Moving on...'}</p> : null}
            {nudge ? <p className="text-sm text-yellow-200" role="status" data-testid="tutorial-nudge">{nudge}</p> : null}
          </div>
          <div className="flex gap-2 pt-8">
            <button type="button" className={ghost} disabled={step === 0} onClick={() => go(step - 1)}>Back</button>
            {isDoStep(s) && !finished ? <button type="button" className={ghost} onClick={showMe}>Show me</button> : null}
            <span className="relative flex flex-1">
              {target.kind === 'next' ? (
                <span className="pointer-events-none" data-guided-target="next">
                  <span aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-2xl ring-4 ring-yellow-300 motion-safe:animate-pulse" />
                  <Pointer>{target.label}</Pointer>
                </span>
              ) : null}
              <button
                type="button" ref={nextBtn} data-testid="tutorial-next"
                className={`${btn} relative flex-1 bg-purple-600 text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-40`}
                disabled={!canAdvance(tutorial, step, progress)}
                onClick={() => (last ? onClose(true) : go(step + 1))}
              >
                {last ? 'Play now' : 'Next'}
              </button>
            </span>
          </div>
        </section>
      </div>
    </div>,
    document.body,
  )
}
