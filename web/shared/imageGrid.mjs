// The 3x3 grid that Image Questions position answers ("Top Left" ... "Bottom Right") are measured on.
// ONE source for both sides, so the cell a question's answer was computed in is exactly the cell the player sees:
//   - backend/services/imageQuestionGenerator.js computes answers with gridCell() and drops objects near a line;
//   - frontend/src/components/puzzles/visual/ImageQuizGame.jsx draws the overlay lines at GRID_LINES.
// Coordinates are fractions (0..1) of the picture's own width and height (not of the element box it is shown in).

/** Where the two vertical and the two horizontal lines are: equal thirds. */
export const GRID_LINES = Object.freeze([1 / 3, 2 / 3])

/** An object whose centre is closer than this (fraction of the picture side) to a line is ambiguous: no question. */
export const GRID_BOUNDARY_MARGIN = 0.05

export const ROW_NAMES = Object.freeze(['Top', 'Middle', 'Bottom'])
export const COL_NAMES = Object.freeze(['Left', 'Center', 'Right'])

/** The nine answer names, row by row. */
export const GRID_CELL_NAMES = Object.freeze(ROW_NAMES.flatMap((r) => COL_NAMES.map((c) => `${r} ${c}`)))

const band = (v) => (v < GRID_LINES[0] ? 0 : v < GRID_LINES[1] ? 1 : 2)

/** True when a bbox is [x, y, w, h] with every value a finite fraction of the picture (0..1) and a visible size. */
export function isNormalizedBbox(bbox) {
  if (!Array.isArray(bbox) || bbox.length < 4) return false
  const [x, y, w, h] = bbox.map(Number)
  if (![x, y, w, h].every(Number.isFinite)) return false
  return x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.0001 && y + h <= 1.0001
}

/** Centre of an [x, y, w, h] bbox (fractions). */
export function bboxCenter(bbox) {
  const [x = 0, y = 0, w = 0, h = 0] = (bbox || []).map(Number)
  return { x: x + w / 2, y: y + h / 2 }
}

/** The cell name ("Middle Left") a point (fractions of the picture) falls in. */
export function gridCell(cx, cy) {
  return `${ROW_NAMES[band(cy)]} ${COL_NAMES[band(cx)]}`
}

/** True when the point is within `margin` of any grid line, across or down (the answer would be a coin toss). */
export function nearGridLine(cx, cy, margin = GRID_BOUNDARY_MARGIN) {
  return GRID_LINES.some((l) => Math.abs(cx - l) < margin || Math.abs(cy - l) < margin)
}

/** True when the text is one of the nine cell names (any case, "Center"/"Middle" alone mean the centre cell). */
export function isGridCellName(text) {
  const t = String(text ?? '').trim().toLowerCase()
  return t === 'center' || t === 'middle' || GRID_CELL_NAMES.some((n) => n.toLowerCase() === t)
}
