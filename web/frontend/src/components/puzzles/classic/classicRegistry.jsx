// --- web classic puzzles (feat/web-puzzles-classic) --- wiring data: renderer + type-map entries, names, home category
import { Suspense } from 'react'
import { lazyWithRetry } from '../../../utils/lazyWithRetry'
import { Merge, Grid3X3, Lightbulb, Flag, Layers, Spline } from 'lucide-react'
import { ClassicErrorBoundary } from './ClassicShell'
import { CLASSIC_NAMES, CLASSIC_TYPES } from './common'

const LAZY = {
  tilemerge: lazyWithRetry(() => import('./TileMergePuzzle')),
  slidetiles: lazyWithRetry(() => import('./SlideTilesPuzzle')),
  lightflip: lazyWithRetry(() => import('./LightFlipPuzzle')),
  safesweep: lazyWithRetry(() => import('./SafeSweepPuzzle')),
  disctower: lazyWithRetry(() => import('./DiscTowerPuzzle')),
  flowpuzzle: lazyWithRetry(() => import('./FlowPuzzle')),
}

function make(type) {
  const Game = LAZY[type]
  return function ClassicRenderer({ puzzle, onAnswer }) {
    return (
      <ClassicErrorBoundary puzzleType={type}>
        <Suspense fallback={<p className="text-white/70 text-center py-10">Loading puzzle...</p>}>
          <Game puzzle={puzzle} onAnswer={onAnswer} />
        </Suspense>
      </ClassicErrorBoundary>
    )
  }
}

export const classicRenderers = Object.fromEntries(CLASSIC_TYPES.map((t) => [t, make(t)]))
export const classicTypeMap = Object.fromEntries(CLASSIC_TYPES.map((t) => [t, t]))
export const classicTypeNames = CLASSIC_NAMES

export const classicCategory = {
  id: 'classic',
  title: 'Logic', // the phone lists these games under its Logic filter
  puzzles: [
    { type: 'tilemerge', name: 'Tile Merge', icon: Merge, color: '#f97316', description: 'Merge tiles to the goal' },
    { type: 'slidetiles', name: 'Slide Tiles', icon: Grid3X3, color: '#3b82f6', description: 'Slide numbers into order' },
    { type: 'lightflip', name: 'Light Flip', icon: Lightbulb, color: '#eab308', description: 'Switch every light off' },
    { type: 'safesweep', name: 'Safe Sweep', icon: Flag, color: '#22c55e', description: 'Clear the minefield' },
    { type: 'disctower', name: 'Disc Tower', icon: Layers, color: '#a855f7', description: 'Move the tower' },
    { type: 'flowpuzzle', name: 'Flow Puzzle', icon: Spline, color: '#06b6d4', description: 'Connect the dots' },
  ],
}

export { isClassicType } from './common'
