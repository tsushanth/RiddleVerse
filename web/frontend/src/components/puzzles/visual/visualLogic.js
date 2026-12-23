// Picture games ported from the Android app: Find Object, Find It (waldopuzzle), Find Differences, Image Questions and
// Image Match. Pure functions only (no React, no fetch), so the rules are unit-tested in test/visual.
//
// Content: the same server rows the phone plays (GET /fetch-next-puzzle-ios/<type>), whose pictures live in Supabase
// Storage (puzzle-images bucket). Nothing here generates pictures.
//
// Rules follow the phone screens (android/.../FindObjectScreenWrapper.kt, WaldoPuzzleScreenWrapper.kt,
// FindDifferencesScreenWrapper.kt, ImageQuestionScreenWrapper.kt, SimpleImageMatchPuzzleScreen.kt):
//   * tap tolerances, hint limits (3), penalties and the score formulas are the phone's;
//   * pass = every target found (scene games), every answer right (Image Match), 60 percent right (Image Questions).
// Deliberate differences, all noted where they apply:
//   * grid-neighbour matching uses the cell computed from the target's x/y percentages. The stored gridRow/gridCol/gridIndex
//     are off by one (1-based) in many rows, which on the phone shifts the forgiving zone one cell down and right;
//   * when a tap matches more than one target the nearest one is taken (the phone takes the first in list order);
//   * Image Match options are shown in a shuffled order (stored rows always list the right answer first);
//   * Find Object and Find It are judged by distance in the picture's own pixels only (hitFindObject), and play only the
//     pictures whose answer points were located by an object detector and accepted (scenePoints.js, served by
//     visualSource.js; tools/scene-points/ in the repo root rebuilds it).

import { imageDistance } from './pictureGeometry.js'
import { isGridCellName } from '../../../../../shared/imageGrid.mjs'

export const VISUAL_TYPES = ['find_object', 'waldopuzzle', 'find_differences', 'imagequestion', 'imagematch']
export const isVisualType = (type) => VISUAL_TYPES.includes(String(type || '').toLowerCase())

// Difficulties the server holds rows for, per type (Supabase puzzles table, 2026-12-21). Find Differences gained Medium
// and Hard rows on 2026-12-21 (tools/find-differences/generate.py).
const SERVER_DIFFICULTIES = {
  find_differences: ['easy', 'medium', 'hard'],
  imagematch: ['easy', 'medium'],
  find_object: ['easy', 'medium', 'hard'],
  waldopuzzle: ['easy', 'medium', 'hard'],
  imagequestion: ['easy', 'medium', 'hard'],
}
const ORDER = ['easy', 'medium', 'hard']

/** The site's level (1..5, Easy..Master) or a stored label as 1..5. */
export function levelOf(puzzle) {
  const d = puzzle?.level ?? puzzle?.difficulty
  if (typeof d === 'number' && Number.isFinite(d)) return clamp(Math.round(d), 1, 5)
  const s = String(d ?? '').trim().toLowerCase()
  if (/^\d+$/.test(s)) return clamp(parseInt(s, 10), 1, 5)
  return { easy: 1, beginner: 1, medium: 2, mixed: 2, hard: 3, expert: 4, master: 5 }[s] || 1
}

/**
 * Server difficulties to ask for, best first. Easy, Medium and Hard ask for the matching rows; Expert and Master play the
 * hardest rows there are, with less time and fewer hints (levelSettings). A type without rows at a difficulty falls back
 * to the nearest one it has.
 */
export function serverDifficultiesFor(type, level) {
  const have = SERVER_DIFFICULTIES[String(type).toLowerCase()] || ORDER
  const want = ORDER[Math.min(2, clamp(level, 1, 5) - 1)]
  const wi = ORDER.indexOf(want)
  return [...have].sort((a, b) => {
    const da = Math.abs(ORDER.indexOf(a) - wi)
    const db = Math.abs(ORDER.indexOf(b) - wi)
    return da - db || ORDER.indexOf(b) - ORDER.indexOf(a)
  })
}

/** Per-level play settings layered on top of the stored row. Levels 1..3 are the phone's own settings. */
export function levelSettings(level) {
  const l = clamp(Math.round(level || 1), 1, 5)
  return {
    level: l,
    timeScale: l === 5 ? 0.5 : l === 4 ? 0.75 : 1,
    maxHints: l === 5 ? 0 : l === 4 ? 1 : 3,
    studySeconds: l === 5 ? 3 : l === 4 ? 4 : 5,      // Image Questions: how long the picture shows before the questions
    allowReveal: l < 5,                               // Image Questions: peek at the picture again (costs 20 points)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Parsing

/** The question object of a stored row: JSON string (sometimes encoded twice), possibly nested under `question`. */
export function parseQuestion(puzzle) {
  let q = puzzle?.question
  for (let i = 0; i < 3 && typeof q === 'string'; i++) {
    try { q = JSON.parse(q) } catch { return null }
  }
  if (!q || typeof q !== 'object') return null
  if (q.question && typeof q.question === 'object' && !Array.isArray(q.question)) q = q.question
  else if (typeof q.question === 'string' && q.question.trim().startsWith('{')) {
    try { const inner = JSON.parse(q.question); if (inner && typeof inner === 'object') q = inner } catch { /* keep outer */ }
  }
  return q
}

function parseJson(v) {
  if (v && typeof v === 'object') return v
  if (typeof v !== 'string' || !v.trim()) return null
  try { return JSON.parse(v) } catch { return null }
}

const isHttp = (u) => typeof u === 'string' && /^https?:\/\//.test(u) && !/placeholder/i.test(u)
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : d)
const str = (v, d = '') => (typeof v === 'string' && v.trim() ? v.trim() : d)
const seconds = (ms, dflt) => Math.max(10, Math.round(num(ms, dflt) / 1000))
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)) }

function gridOf(q) {
  const g = q?.gridConfig || {}
  const rows = clamp(Math.round(num(g.rows, 6)), 1, 50)
  const cols = clamp(Math.round(num(g.cols, 8)), 1, 50)
  return { rows, cols }
}

/** Grid cell (row, col), 0-based, holding a point given in image percentages. */
export function cellAt(x, y, grid) {
  return {
    row: clamp(Math.floor((y / 100) * grid.rows), 0, grid.rows - 1),
    col: clamp(Math.floor((x / 100) * grid.cols), 0, grid.cols - 1),
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Find Object

/** Game model for a find_object row, or null when the row cannot be played (no picture, no targets). */
export function normalizeFindObject(puzzle) {
  const q = parseQuestion(puzzle)
  if (!q || !isHttp(q.imageUrl)) return null
  const grid = gridOf(q)
  const seen = new Set()
  const targets = []
  for (const [i, o] of (Array.isArray(q.objectsToFind) ? q.objectsToFind : []).entries()) {
    if (!o || typeof o !== 'object') continue
    const name = str(o.objectTypeName, str(o.name))
    const x = num(o.x, NaN), y = num(o.y, NaN)
    if (!name || !Number.isFinite(x) || !Number.isFinite(y)) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue                     // the phone counts a name once (found objects are matched by name)
    seen.add(key)
    const instances = (Array.isArray(o.allValidInstances) ? o.allValidInstances : [])
      .map((s) => ({ x: num(s?.x, NaN), y: num(s?.y, NaN) }))
      .filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y))
    targets.push({
      id: str(String(o.id ?? ''), `t${i}`),
      name,
      hint: str(o.hint, `Look for the ${name}`),
      x: clamp(x, 0, 100),
      y: clamp(y, 0, 100),
      tolerance: num(o.tolerance, 15),
      size: str(o.size, 'medium'),
      confidence: str(o.confidence, 'good'),
      totalInstances: Math.max(1, Math.round(num(o.totalInstancesOfType, 1))),
      instances: instances.length ? instances : [{ x: clamp(x, 0, 100), y: clamp(y, 0, 100) }],
    })
  }
  if (!targets.length) return null
  return {
    type: 'find_object',
    imageUrl: q.imageUrl,
    // Stored as 1024x512 on every row; the files are 1024x1024. Layout and hit judging use the loaded picture's natural size.
    imageWidth: num(q.imageWidth, 1024),
    imageHeight: num(q.imageHeight, 512),
    theme: str(q.theme, 'Find the objects'),
    instructions: `Find and tap: ${targets.map((t) => t.name).join(', ')}`,
    timeLimit: seconds(q.timeLimit, 300000),
    grid,
    targets,
  }
}

/**
 * How close (percent of the picture's longer side, measured in the picture's own pixels) a click must be to a Find Object
 * target's stored point to find it. The stored points are a vision model's grid-cell guesses, so they sit on the object but
 * rarely at its centre: 12 percent covers a click anywhere on a typical object (about a tenth of the picture wide) while a
 * click on an object across the table misses.
 */
export const FIND_OBJECT_RADIUS = 12

/**
 * Which unfound target a click at (x, y), in percent of the picture's natural size, finds, or null. Judged in the
 * picture's own coordinates: within FIND_OBJECT_RADIUS of one of the target's stored instances; the nearest one wins.
 * `natural` is the picture's natural size (the Find Object files are 1024x1024; the rows' imageWidth/imageHeight say
 * 1024x512 and are not used). Returns the click point, which is where the found marker is drawn.
 *
 * Deliberately not the phone's rule: the phone also accepts any click in the target's grid cell or a neighbouring one
 * (3 x 3 cells of an 8 x 6 grid, over a third of the picture across) within a 31 percent radius, so a click almost
 * anywhere found the nearest object, whatever was clicked.
 */
export function hitFindObject(model, x, y, foundIds = [], natural = { w: 1, h: 1 }) {
  let best = null
  for (const t of model.targets) {
    if (foundIds.includes(t.id)) continue
    for (const inst of t.instances) {
      const d = imageDistance({ x, y }, inst, natural?.w, natural?.h)
      if (d <= FIND_OBJECT_RADIUS && (!best || d < best.d)) best = { id: t.id, d, x, y }
    }
  }
  return best
}

/** Phone: found share of 100, minus 2 per wrong tap and 3 per hint. */
export function scoreFindObject(found, total, wrong, hints) {
  return Math.max(0, Math.floor((found / total) * 100) - wrong * 2 - hints * 3)
}

// ---------------------------------------------------------------------------------------------------------------------
// Find It (waldopuzzle)

export function normalizeWaldo(puzzle) {
  const q = parseQuestion(puzzle)
  if (!q || !isHttp(q.imageUrl)) return null
  const grid = gridOf(q)
  const targets = []
  for (const [i, o] of (Array.isArray(q.hiddenObjects) ? q.hiddenObjects : []).entries()) {
    if (!o || typeof o !== 'object') continue
    const name = str(o.name)
    if (!name) continue
    let x = num(o.xPercent, NaN), y = num(o.yPercent, NaN)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      const cell = num(o.gridCell, NaN)
      if (!Number.isFinite(cell)) continue
      x = ((cell % grid.cols) + 0.5) * (100 / grid.cols)
      y = (Math.floor(cell / grid.cols) + 0.5) * (100 / grid.rows)
    }
    targets.push({
      id: String(o.id ?? `t${i}`),
      name,
      description: str(o.description),
      hint: str(o.hint, `Look for the ${name}`),
      x: clamp(x, 0, 100),
      y: clamp(y, 0, 100),
      instances: [{ x: clamp(x, 0, 100), y: clamp(y, 0, 100) }],
    })
  }
  if (!targets.length) return null
  return {
    type: 'waldopuzzle',
    imageUrl: q.imageUrl,
    imageWidth: num(q.imageWidth, 1024),
    imageHeight: num(q.imageHeight, 1024),
    theme: str(q.theme, 'Find It'),
    instructions: str(q.description, `Find ${targets.length} hidden objects`),
    timeLimit: seconds(q.timeLimit, 300000),
    grid,
    targets,
  }
}

/**
 * Find It is judged like Find Object (hitFindObject: within FIND_OBJECT_RADIUS of the stored point, in the picture's own
 * pixels). Not the phone's rule (8 percent on both axes, or within 2 cells of an 8 x 6 grid: a 5 x 5 block of cells, most
 * of the picture), which let a click almost anywhere find the nearest object.
 */
export function hitWaldo(model, x, y, foundIds = [], natural = { w: 1, h: 1 }) {
  return hitFindObject(model, x, y, foundIds, natural)
}

/** Phone: found share of 100, minus 3 per wrong tap and 5 per hint, plus 1 per 10 seconds left. */
export function scoreWaldo(found, total, wrong, hints, secondsLeft) {
  return Math.max(0, Math.floor((found / total) * 100) - wrong * 3 - hints * 5 + Math.floor(Math.max(0, secondsLeft) / 10))
}

// ---------------------------------------------------------------------------------------------------------------------
// Find Differences: one picture holding both scenes side by side; differences are stored per half

export function normalizeFindDifferences(puzzle) {
  const q = parseQuestion(puzzle)
  if (!q || !isHttp(q.imageUrl)) return null
  const diffs = []
  for (const [i, d] of (Array.isArray(q.differences) ? q.differences : []).entries()) {
    if (!d || typeof d !== 'object') continue
    const x = num(d.x ?? d.x_percentage, NaN), y = num(d.y ?? d.y_percentage, NaN)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const side = str(d.side, 'right').toLowerCase()
    const full = toFullImagePercent(clamp(x, 0, 100), clamp(y, 0, 100), side)
    diffs.push({ id: String(d.id ?? `d${i}`), description: str(d.description, 'A difference'), x: full.x, y: full.y, side, tolerance: num(d.tolerance, 20) })
  }
  if (!diffs.length) return null
  return {
    type: 'find_differences',
    imageUrl: q.imageUrl,
    imageWidth: num(q.imageWidth, 1792),
    imageHeight: num(q.imageHeight, 1024),
    theme: str(q.theme, 'Find the differences'),
    instructions: `Find all ${diffs.length} differences between the left and right pictures. Tap them in the right picture.`,
    timeLimit: seconds(q.timeLimit, 300000),
    targets: diffs,
  }
}

/** Phone mapping: a right-side difference at x maps to 50 + x/2 of the whole picture, a left-side one to x/2. */
export function toFullImagePercent(x, y, side) {
  if (side === 'right') return { x: 50 + x * 0.5, y }
  if (side === 'left') return { x: x * 0.5, y }
  return { x, y }
}

/** Phone: a tap finds an unfound difference within its tolerance (percent of the whole picture). */
export function hitDifference(model, x, y, foundIds = []) {
  let best = null
  for (const t of model.targets) {
    if (foundIds.includes(t.id)) continue
    const d = Math.hypot(t.x - x, t.y - y)
    if (d <= t.tolerance && (!best || d < best.d)) best = { id: t.id, d, x: t.x, y: t.y }
  }
  return best
}

/** Phone: found share of 100, minus 5 per wrong tap and 10 per hint. */
export function scoreDifferences(found, total, wrong, hints) {
  return Math.max(0, Math.floor((found / total) * 100) - wrong * 5 - hints * 10)
}

// ---------------------------------------------------------------------------------------------------------------------
// Shared for the scene games

export const SCENE = {
  find_object: { normalize: normalizeFindObject, hit: hitFindObject, score: (s) => scoreFindObject(s.found, s.total, s.wrong, s.hints) },
  waldopuzzle: { normalize: normalizeWaldo, hit: hitWaldo, score: (s) => scoreWaldo(s.found, s.total, s.wrong, s.hints, s.secondsLeft) },
  find_differences: { normalize: normalizeFindDifferences, hit: hitDifference, score: (s) => scoreDifferences(s.found, s.total, s.wrong, s.hints) },
}

// ---------------------------------------------------------------------------------------------------------------------
// Image Questions: study the picture, then answer questions about it from memory

export const IMAGE_REVEAL_PENALTY = 20

export const sameAnswer = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

export function normalizeImageQuestion(puzzle) {
  const q = parseQuestion(puzzle)
  if (!q || !isHttp(q.imageUrl)) return null
  const questions = []
  for (const [i, it] of (Array.isArray(q.questions) ? q.questions : []).entries()) {
    const text = str(it?.question)
    const answer = str(it?.answer, str(it?.correctAnswer))
    const options = (Array.isArray(it?.options) ? it.options : []).map((o) => String(o ?? '').trim()).filter(Boolean)
    if (!text || !answer || options.length < 2 || !options.some((o) => sameAnswer(o, answer))) continue
    const kind = String(it?.type ?? '').toLowerCase() === 'location' || isGridCellName(answer) ? 'location' : String(it?.type ?? 'other').toLowerCase()
    questions.push({ id: String(it.id ?? i + 1), question: text, answer, options, hint: str(it.hint), kind })
  }
  if (!questions.length) return null
  return {
    type: 'imagequestion',
    hasPositionQuestion: questions.some((x) => x.kind === 'location'),   // turns the 3x3 grid overlay on by default
    imageUrl: q.imageUrl,
    theme: str(q.theme, 'Image Questions'),
    timeLimit: seconds(q.timeLimit, 120000),
    questions: seededShuffle(questions, seedOf(puzzle?.puzzleId ?? q.puzzleId)),   // the phone shuffles the questions
  }
}

/** Phone: right share of 100 plus up to 20 for time left, capped at 100, minus 20 per extra look at the picture. */
export function scoreImageQuestion(correct, total, secondsLeft, totalSeconds, reveals) {
  const base = Math.min(100, Math.floor((correct / total) * 100) + Math.floor((Math.max(0, secondsLeft) / Math.max(1, totalSeconds)) * 20))
  return Math.max(0, base - reveals * IMAGE_REVEAL_PENALTY)
}

/** Phone: pass with at least 60 percent of the questions right (rounded down). */
export const imageQuestionPassed = (correct, total) => correct >= Math.floor(total * 0.6)

// ---------------------------------------------------------------------------------------------------------------------
// Image Match: a photo and a question about it, four options

const PLACEHOLDER_OPTION = /^(alternative|option)\s+(location\s+)?\d+$/i

export function normalizeImageMatch(puzzle) {
  const q = parseQuestion(puzzle)
  if (!q) return null
  const ans = parseJson(puzzle?.answer) || {}
  const ansQs = Array.isArray(ans.questions) ? ans.questions : []
  const ansList = Array.isArray(ans.correctAnswers) ? ans.correctAnswers : []
  const primary = [q.primaryImage?.url, q.primaryImage?.smallUrl, q.imageUrl].find(isHttp) || ''
  const seed = seedOf(puzzle?.puzzleId ?? q.puzzleId)
  const questions = []
  for (const [i, it] of (Array.isArray(q.questions) ? q.questions : []).entries()) {
    const text = str(it?.question)
    const fromAnswer = ansQs.find((a) => a && a.id != null && a.id === it?.id) || ansQs[i]
    const answer = [it?.correctAnswer, it?.answer, fromAnswer?.correctAnswer, fromAnswer?.answer, ansList[i]]
      .map((v) => (v == null ? '' : String(v).trim())).find(Boolean) || ''
    const options = (Array.isArray(it?.options) ? it.options : []).map((o) => String(o ?? '').trim()).filter(Boolean)
    if (!text || !answer || options.length < 2 || !options.includes(answer) || options.some((o) => PLACEHOLDER_OPTION.test(o))) continue
    const imageUrl = [it?.image?.url, it?.image?.smallUrl].find(isHttp) || primary
    if (!imageUrl) continue
    questions.push({ id: String(it.id ?? i + 1), question: text, answer, options: seededShuffle(options, seed + i), hint: str(it.hint), imageUrl })
  }
  if (!questions.length) return null
  return {
    type: 'imagematch',
    imageUrl: primary || questions[0].imageUrl,
    theme: str(q.title, str(q.theme, 'Image Match')),
    timeLimit: seconds(q.timeLimit, 120000),
    questions,
  }
}

/** Phone: right share of 100, minus 5 per wrong answer, plus 1 per 10 seconds left. */
export function scoreImageMatch(correct, total, wrong, secondsLeft) {
  return Math.max(0, Math.floor((correct / total) * 100) - wrong * 5 + Math.floor(Math.max(0, secondsLeft) / 10))
}

/** Phone: pass only with every question right. */
export const imageMatchPassed = (correct, total) => correct >= total

// ---------------------------------------------------------------------------------------------------------------------

export const NORMALIZERS = {
  find_object: normalizeFindObject,
  waldopuzzle: normalizeWaldo,
  find_differences: normalizeFindDifferences,
  imagequestion: normalizeImageQuestion,
  imagematch: normalizeImageMatch,
}

/** Game model for any of the five types, or null when the row cannot be played. */
export function normalizeVisual(type, puzzle) {
  const fn = NORMALIZERS[String(type || '').toLowerCase()]
  try { return fn ? fn(puzzle) : null } catch { return null }
}

export function seedOf(s) {
  let h = 2166136261
  for (const ch of String(s ?? '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Same input and seed, same order (so a server render and the browser agree). */
export function seededShuffle(list, seed) {
  const a = [...list]
  let s = (seed >>> 0) || 1
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

export const formatClock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`
