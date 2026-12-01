import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { lazyWithRetry } from '../../utils/lazyWithRetry'
import { markTutorialSeen } from '../../utils/tutorialSeen.js'
import { firstVisitPlan, tutorialSlugFor } from './tutorialMap'

const TutorialModal = lazyWithRetry(() => import('./TutorialModal'))

/**
 * The "Show me how to play" control for one puzzle, used on every surface that plays a game (public play page, Daily,
 * signed-in puzzle page). Renders nothing for a type without a tutorial. Always reachable while playing: the tutorial opens
 * over the puzzle and pauses its clocks (see utils/tutorialPause.js); closing returns to the same board.
 *
 *   type     the puzzle type as the surface knows it (aliases and case are resolved)
 *   surface  'play' | 'puzzle' | 'daily'; decides whether the first visit opens it by itself or only pulses the button
 *   typeMap  PuzzleRenderer's alias map (optional)
 */
export default function TutorialHelp({ type, surface = 'play', typeMap, className = '' }) {
  const slug = tutorialSlugFor(type, typeMap)
  const [open, setOpen] = useState(false)
  const [pulse, setPulse] = useState(false)
  const button = useRef(null)
  const initFor = useRef(null)

  // Once per game on this surface (the ref also keeps a StrictMode double run from undoing the hint).
  useEffect(() => {
    if (initFor.current === slug) return
    initFor.current = slug
    const plan = firstVisitPlan({ surface, slug })
    setOpen(plan.open)
    setPulse(plan.pulse)
  }, [slug, surface])

  const close = useCallback(() => {
    if (slug) markTutorialSeen(slug)
    setOpen(false)
    setPulse(false)
    button.current?.focus()
  }, [slug])

  if (!slug) return null
  return (
    <div className={className} data-tutorial-help={slug}>
      <button
        ref={button}
        type="button"
        onClick={() => { setPulse(false); setOpen(true) }}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-2 glass rounded-xl px-4 min-h-[44px] font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${pulse ? 'ring-4 ring-yellow-300 motion-safe:animate-pulse' : ''}`}
      >
        <span aria-hidden="true">{'\u25b6'}</span> Show me how to play
      </button>
      {pulse ? <span className="ml-3 text-sm text-yellow-200" data-testid="tutorial-hint">New here? Tap for a quick guide.</span> : null}
      {open ? (
        <Suspense fallback={null}>
          <TutorialModal slug={slug} onClose={close} />
        </Suspense>
      ) : null}
    </div>
  )
}
