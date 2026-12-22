// Where the picture games get their puzzles: the same endpoint the Android app calls
// (GET /fetch-next-puzzle-ios/<type>?difficulty=...), at the difficulty that matches the site's level. Pictures are the rows'
// Supabase Storage URLs. A row that cannot be played (no picture, no targets) is skipped and the next one is asked for.
import { isVisualType, normalizeVisual, serverDifficultiesFor, levelOf } from './visualLogic.js'

const BASE = import.meta.env?.DEV ? '' : 'https://puzzleverseai.com'
const TRIES_PER_DIFFICULTY = 3

/**
 * Next puzzle for a picture game at `level` (1..5), as a page puzzle object carrying the level, or null when the server
 * has none (the page then uses its usual fallback).
 */
export async function nextVisualPuzzle(type, level, fetchImpl = globalThis.fetch) {
  if (!isVisualType(type) || typeof fetchImpl !== 'function') return null
  const lvl = levelOf({ difficulty: level })
  for (const difficulty of serverDifficultiesFor(type, lvl)) {
    for (let i = 0; i < TRIES_PER_DIFFICULTY; i++) {
      let body
      try {
        const res = await fetchImpl(`${BASE}/fetch-next-puzzle-ios/${encodeURIComponent(type)}?difficulty=${difficulty}`)
        if (!res || !res.ok) break
        body = await res.json()
      } catch {
        break
      }
      const row = body?.success ? body.puzzleData : null
      if (!row) break
      if (normalizeVisual(type, row)) return { ...row, puzzleType: type, difficulty: lvl, serverDifficulty: difficulty }
    }
  }
  return null
}
