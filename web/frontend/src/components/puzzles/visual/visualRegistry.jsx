// --- web picture games (feat/web-visual-image-games) --- the phone's Find Object, Find It, Find Differences, Image Questions
// and Image Match. Picked up by import.meta.glob in PuzzleRenderer.jsx. Puzzles: visualSource.js (the phone's endpoint).
import { useEffect } from 'react'
import TapSceneGame from './TapSceneGame'
import ImageQuizGame from './ImageQuizGame'

/** Names as the phone shows them (QuizCategories.kt). */
export const visualTypeNames = {
  find_object: 'Find Object',
  waldopuzzle: 'Find It',
  find_differences: 'Find Differences',
  imagequestion: 'Image Questions',
  imagematch: 'Image Match',
}

function useTabTitle(type) {
  useEffect(() => {
    if (typeof document !== 'undefined') document.title = `${visualTypeNames[type]} | RiddleVerse`
  }, [type])
}

function make(type, Game, displayName) {
  function Renderer({ puzzle, onAnswer }) {
    useTabTitle(type)
    return <Game type={type} puzzle={puzzle} onAnswer={onAnswer} />
  }
  Renderer.displayName = displayName
  return Renderer
}

export const visualRenderers = {
  find_object: make('find_object', TapSceneGame, 'FindObjectPuzzle'),
  waldopuzzle: make('waldopuzzle', TapSceneGame, 'FindItPuzzle'),
  find_differences: make('find_differences', TapSceneGame, 'FindDifferencesPuzzle'),
  imagequestion: make('imagequestion', ImageQuizGame, 'ImageQuestionsPuzzle'),
  imagematch: make('imagematch', ImageQuizGame, 'ImageMatchPuzzle'),
}

export const visualTypeMap = {
  find_object: 'find_object',
  waldopuzzle: 'waldopuzzle',
  find_differences: 'find_differences',
  imagequestion: 'imagequestion',
  imagematch: 'imagematch',
}
