import { Component, useEffect } from 'react'
import { reportWebFailure } from '../../utils/failureReporter'

/** Where "Back to puzzles" goes: the public player lives under /play, the signed-in app's puzzle list is the home page. */
export function backToPuzzlesHref(pathname) {
  return typeof pathname === 'string' && /^\/play(\/|$)/.test(pathname) ? '/play' : '/'
}

/**
 * What a player sees instead of a blank page when a puzzle cannot be shown. Plain anchor and button (no router, no state)
 * so it still works when something above it is what broke.
 */
export function PuzzleFallbackView({ message = 'This puzzle could not be shown.', backHref = '/', onReload, extra = null }) {
  const reload = onReload || (() => window.location.reload())
  return (
    <div role="alert" className="text-center space-y-4 py-8" data-testid="puzzle-fallback">
      <p className="text-white font-semibold">{message}</p>
      <p className="text-white/60 text-sm">Reload to try again, or head back and pick another puzzle.</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={reload}
          className="min-h-[44px] px-5 rounded-xl bg-purple-500 hover:bg-purple-600 text-white font-semibold"
        >
          Reload
        </button>
        <a
          href={backHref}
          className="min-h-[44px] inline-flex items-center px-5 rounded-xl bg-white/20 hover:bg-white/30 text-white font-semibold"
        >
          Back to puzzles
        </a>
        {extra}
      </div>
    </div>
  )
}

/** The fallback with the back link chosen from the current page (used by the per-family boundaries). */
export function PuzzleFallbackHere({ message, extra }) {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/'
  return <PuzzleFallbackView message={message} backHref={backToPuzzlesHref(path)} extra={extra} />
}

/** A puzzle whose data this game cannot read (missing, empty or an unknown shape): show the fallback and report it once. */
export function PuzzleDataProblem({ puzzleType, puzzle, detail }) {
  const puzzleId = puzzle?.puzzleId
  useEffect(() => {
    reportWebFailure(`puzzle-data:${puzzleType}`, new Error(detail || `unreadable ${puzzleType} puzzle data`), { puzzleId })
  }, [puzzleType, puzzleId, detail])
  const path = typeof window !== 'undefined' ? window.location.pathname : '/'
  return <PuzzleFallbackView message="This puzzle could not be loaded." backHref={backToPuzzlesHref(path)} />
}

/**
 * Catches a render crash anywhere in the puzzle area so one bad puzzle never blanks the whole page.
 * Reports through the existing web failure reporter. A new puzzle (resetKey) clears the error.
 */
export class PuzzleErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null, resetKey: props.resetKey }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey }
    return null
  }
  componentDidCatch(error) {
    reportWebFailure(`puzzle-render:${this.props.puzzleType}`, error, { puzzleId: this.props.resetKey })
  }
  render() {
    if (this.state.error) {
      const path = typeof window !== 'undefined' ? window.location.pathname : '/'
      return <PuzzleFallbackView message="Something went wrong with this puzzle." backHref={backToPuzzlesHref(path)} />
    }
    return this.props.children
  }
}
