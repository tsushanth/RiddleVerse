// Where the picture games get their puzzles: the same endpoint the Android app calls
// (GET /fetch-next-puzzle-ios/<type>?difficulty=...), at the difficulty that matches the site's level. Pictures are the rows'
// Supabase Storage URLs. A row that cannot be played (no picture, no targets) is skipped and the next one is asked for.
// Find Object is the exception: its server rows' answer points are mostly not on their objects (checked by eye on
// 2026-12-21: about 1 row in 4 at Easy, almost none at Medium and Hard), so it plays only the rows in
// findObjectVerified.js, every one checked, in a shuffle bag kept on this device. It never asks the server.
import { isVisualType, normalizeVisual, serverDifficultiesFor, levelOf } from './visualLogic.js'
import { nextBagIndex } from '../imagepuzzle/imagePuzzleBag.js'
import VERIFIED_FIND_OBJECT from './findObjectVerified.js'

const BASE = import.meta.env?.DEV ? '' : 'https://puzzleverseai.com'
const TRIES_PER_DIFFICULTY = 3

/**
 * Next puzzle for a picture game at `level` (1..5), as a page puzzle object carrying the level, or null when the server
 * has none (the page then uses its usual fallback).
 */
export async function nextVisualPuzzle(type, level, fetchImpl = globalThis.fetch, storage = defaultStorage()) {
  if (!isVisualType(type)) return null
  const lvl = levelOf({ difficulty: level })
  if (String(type).toLowerCase() === 'find_object') return verifiedFindObjectPuzzle(lvl, storage)
  if (typeof fetchImpl !== 'function') return null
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

export const FIND_OBJECT_BAG_KEY = 'rv_findobject_verified_bag'
export const verifiedFindObjectRows = () => VERIFIED_FIND_OBJECT

function defaultStorage() {
  try { return globalThis.localStorage || memoryStorage() } catch { return memoryStorage() }
}
function memoryStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) } }
}

/** A row of findObjectVerified.js as the page puzzle object the game takes (same shape as a server row). */
export function verifiedRowAsPuzzle(row, level) {
  const question = {
    puzzleId: row.puzzleId,
    theme: row.theme,
    imageUrl: row.imageUrl,
    timeLimit: row.timeLimit,
    objectsToFind: row.objects.map((o) => ({ ...o, hint: `Look for the ${o.name}` })),
  }
  return { puzzleId: row.puzzleId, rowId: row.rowId, question: JSON.stringify(question), puzzleType: 'find_object', difficulty: level, verified: true }
}

/** Next verified Find Object puzzle: every one once, in a shuffled order kept on this device, before any repeats. */
export function verifiedFindObjectPuzzle(level, storage = defaultStorage(), rows = VERIFIED_FIND_OBJECT) {
  const index = nextBagIndex(storage, FIND_OBJECT_BAG_KEY, rows.length)
  return index === null ? null : verifiedRowAsPuzzle(rows[index], level)
}
