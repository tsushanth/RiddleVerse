import { Component } from 'react'
import { trackPuzzleEvent } from '../../../utils/puzzleEvents'
import { reportWebFailure } from '../../../utils/failureReporter'
import { PuzzleFallbackHere } from '../PuzzleFallback'

/** Catches render errors inside a grid game, reports them and offers a way out. */
export default class GridErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    trackPuzzleEvent('error', this.props.puzzleType, {
      difficulty: this.props.difficulty,
      errorMessage: (error && error.message) || 'render error',
    })
    reportWebFailure(`puzzle-render:${this.props.puzzleType}`, error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <PuzzleFallbackHere
        message="Something went wrong loading this puzzle."
        extra={
          <button
            type="button"
            onClick={() => this.props.onSkip && this.props.onSkip()}
            className="min-h-[44px] px-5 rounded-xl bg-white/20 hover:bg-white/30 text-white font-semibold"
          >
            Skip this puzzle
          </button>
        }
      />
    )
  }
}
