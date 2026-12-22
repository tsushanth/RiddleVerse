// Phone memory games the web generates in the browser, like the Android app does (no server round trip).
// PuzzlePage asks localPhonePuzzle(type, level) first; a non-null puzzle is played as is.
import { generatePairPuzzle } from './memoryPairsLogic.js'

export const phoneMemoryNames = { memorypreviouspair: 'Memory Pairs', imagevortex: 'Image Vortex' }

const norm = (t) => String(t || '').toLowerCase()

/** level: the page's 1..5. Returns a puzzle object for the browser-generated games, otherwise null. */
export function localPhonePuzzle(type, level, now = Date.now(), rng = Math.random) {
  const t = norm(type)
  const base = { puzzleId: `local-${t}-${now}`, puzzleType: t, hint: '', options: [], difficulty: level, level }
  if (t === 'memorypreviouspair') return { ...base, ...generatePairPuzzle(level, rng) }
  if (t === 'imagevortex') return { ...base, question: JSON.stringify({ game: 'imagevortex', level }), answer: '{"local":true}' }
  return null
}
