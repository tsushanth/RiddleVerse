// Phone-game ports (Math Crossword, Word Connotations, Geography): picked up by import.meta.glob in PuzzleRenderer.jsx.
// Signed-in /puzzle/<type> only (not in the public /play catalog: Word Connotations needs the server's word sets).
import { Suspense, useEffect } from 'react'
import { lazyWithRetry } from '../../../utils/lazyWithRetry'

const LAZY = {
  mathcrossword: lazyWithRetry(() => import('./MathCrosswordPuzzle.jsx')),
  connotationwords: lazyWithRetry(() => import('./ConnotationPuzzle.jsx')),
}

// file: the component's path under components/puzzles (test/play/tutorialSurfaces reads the screen through the renderer's name).
function make(key, file) {
  const Game = LAZY[key]
  function Renderer({ puzzle, onAnswer }) {
    useEffect(() => {
      if (typeof document !== 'undefined') document.title = `${mathgeoTypeNames[key]} | RiddleVerse`
    }, [])
    return (
      <Suspense fallback={<p role="status" className="text-white/70 text-center py-10">Loading puzzle...</p>}>
        <Game puzzle={puzzle} onAnswer={onAnswer} />
      </Suspense>
    )
  }
  Renderer.displayName = file.split('/').pop()
  Object.defineProperty(Renderer, 'name', { value: file })
  return Renderer
}

export const mathgeoRenderers = {
  mathcrossword: make('mathcrossword', 'mathgeo/MathCrosswordPuzzle'),
  connotationwords: make('connotationwords', 'mathgeo/ConnotationPuzzle'),
}

export const mathgeoTypeMap = {
  mathcrossword: 'mathcrossword',
  mathCrossword: 'mathcrossword',
  connotationwords: 'connotationwords',
  connotationWords: 'connotationwords',
  wordconnotation: 'connotationwords',
}

export const mathgeoTypeNames = {
  mathcrossword: 'Math Crossword',
  connotationwords: 'Word Connotations',
}

/** Types whose result screen must not print puzzle.answer (the games give their own feedback). */
export const MATHGEO_TYPES = Object.keys(mathgeoTypeNames)
