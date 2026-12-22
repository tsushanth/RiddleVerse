// Where the picture games get their puzzles: the same endpoint the Android app calls
// (GET /fetch-next-puzzle-ios/<type>?difficulty=...), at the difficulty that matches the site's level. Pictures are the rows'
// Supabase Storage URLs. A row that cannot be played (no picture, no targets) is skipped and the next one is asked for.
// Find Object and Find It are the exception: most of their server rows' answer points were guesses that are not on their
// objects, so they play only the pictures in scenePoints.js, whose points an object detector located and acceptance rules
// kept (tools/scene-points/ rebuilds it), in a shuffle bag kept on this device. They never ask the server.
import { isVisualType, normalizeVisual, serverDifficultiesFor, levelOf } from './visualLogic.js'
import { nextBagIndex } from '../imagepuzzle/imagePuzzleBag.js'

export const SCENE_POINT_TYPES = ['find_object', 'waldopuzzle']
// Loaded on first use: a separate chunk, fetched only when one of the two games opens.
let scenePoints = null
export async function loadScenePoints() {
  if (!scenePoints) scenePoints = (await import('./scenePoints.js')).default
  return scenePoints
}

const BASE = import.meta.env?.DEV ? '' : 'https://puzzleverseai.com'
const TRIES_PER_DIFFICULTY = 3

/**
 * Next puzzle for a picture game at `level` (1..5), as a page puzzle object carrying the level, or null when the server
 * has none (the page then uses its usual fallback).
 */
export async function nextVisualPuzzle(type, level, fetchImpl = globalThis.fetch, storage = defaultStorage()) {
  if (!isVisualType(type)) return null
  const lvl = levelOf({ difficulty: level })
  if (SCENE_POINT_TYPES.includes(String(type).toLowerCase())) return sceneOf(String(type).toLowerCase(), lvl, storage, await loadScenePoints())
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

export const sceneBagKey = (type, difficulty) => `rv_scenebag_${type}_${difficulty}`

function defaultStorage() {
  try { return globalThis.localStorage || memoryStorage() } catch { return memoryStorage() }
}
function memoryStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) } }
}

/** An entry of scenePoints.js as the page puzzle object the game takes (the same shape as a server row). */
export function sceneEntryAsPuzzle(type, e, level) {
  const q = { puzzleId: e.puzzleId, theme: e.theme, imageUrl: e.imageUrl, timeLimit: e.timeLimit }
  if (type === 'find_object') {
    q.objectsToFind = e.objects.map((o) => ({
      id: o.id, name: o.name, x: o.points[0][0], y: o.points[0][1], hint: `Look for the ${o.name}`,
      allValidInstances: o.points.map(([x, y]) => ({ x, y })),
    }))
  } else {
    if (e.instructions) q.description = e.instructions
    q.hiddenObjects = e.objects.map((o) => ({ id: o.id, name: o.name, description: o.description || '', xPercent: o.points[0][0], yPercent: o.points[0][1] }))
  }
  return { puzzleId: e.puzzleId, rowId: e.rowId, question: JSON.stringify(q), puzzleType: type, difficulty: level, serverDifficulty: e.difficulty, verified: e.source || true }
}

/**
 * Next Find Object / Find It puzzle at `level` from the accepted pictures: the matching difficulty (Expert and Master play
 * Hard, with less time and fewer hints), else the nearest one that has pictures; every picture once, in a shuffled order
 * kept on this device, before any repeats. Null only when there are none at all (never a server row).
 */
export function sceneOf(type, level, storage = defaultStorage(), points = scenePoints) {
  const all = (points && points[type]) || []
  for (const d of serverDifficultiesFor(type, level)) {
    const list = all.filter((e) => e.difficulty === d)
    const index = nextBagIndex(storage, sceneBagKey(type, d), list.length)
    if (index !== null) return sceneEntryAsPuzzle(type, list[index], level)
  }
  return null
}
