// Where the Pop the Antonyms balloons sit. Each balloon gets its own grid cell and a small random offset inside that cell,
// so no two balloons can ever overlap (matching pairs included) and every balloon stays inside the play area, at any width.
// Same idea as the phone (AntonymBalloonPuzzleScreen.kt: a grid that always fits the area). The old web layout picked
// random percent positions with no collision check, so balloons, and often both words of a pair, were stacked on each other.
//
// The box returned for a balloon covers the whole tappable button (the pill and its string), with room kept in the cell for
// the float animation (it rises FLOAT_PX) and for the selected pill growing by SELECT_SCALE.

export const GAP = 6 // minimum space between a balloon and its cell edge, so between two balloons it is at least 2 * GAP
export const FLOAT_PX = 8 // the float animation moves a balloon up by this much
export const SELECT_SCALE = 1.1 // the selected pill is drawn at 110%
export const PILL_H = 48 // pill height (two lines of small text fit)
export const STRING_H = 20 // the string under the pill
export const BALLOON_H = PILL_H + STRING_H
export const MIN_CELL_W = 90 // narrowest cell: a 360px phone (about 280px of area) gets 3 columns
export const MAX_BALLOON_W = 150
export const JITTER_Y = 14 // extra cell height so balloons do not sit in rigid rows

/** Deterministic random numbers in [0, 1) from a 32-bit seed (mulberry32), so a resize keeps the same layout. */
export function seededRandom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Columns for `count` balloons in an area `width` px wide: as many as fit at MIN_CELL_W, at most a balanced grid. */
export function columnsFor(count, width) {
  if (count <= 0) return 1
  const fit = Math.max(1, Math.floor(width / MIN_CELL_W))
  const balanced = Math.ceil(Math.sqrt(count * 1.2)) // 8 -> 4 x 2, 12 -> 4 x 3, 16 -> 5 x 4 on a wide screen
  return Math.max(1, Math.min(fit, balanced, count))
}

/**
 * Lay out `count` balloons in an area `width` px wide.
 * Returns { width, height, cols, rows, boxes: [{ x, y, w, h }] }: px from the area's top-left; the area must be `height` tall.
 * Balloon i goes to cell order[i], where order is a seeded shuffle of the cells, so the free cells of a grid that does not
 * fill its last row are spread out rather than all at the end.
 */
export function layoutBalloons(count, width, seed = 1) {
  const n = Math.max(0, count | 0)
  const W = Math.max(0, width)
  const cols = columnsFor(n, W)
  const rows = Math.max(1, Math.ceil(n / cols))
  const cellW = W / cols
  // the pill may grow to SELECT_SCALE when selected: keep that grown pill inside the cell's GAP margin
  const w = Math.max(0, Math.min(MAX_BALLOON_W, (cellW - 2 * GAP) / SELECT_SCALE))
  const growX = (w * (SELECT_SCALE - 1)) / 2
  const growY = (PILL_H * (SELECT_SCALE - 1)) / 2
  const cellH = BALLOON_H + 2 * GAP + FLOAT_PX + 2 * growY + JITTER_Y
  const rand = seededRandom(seed)

  const cells = Array.from({ length: cols * rows }, (_, i) => i)
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[cells[i], cells[j]] = [cells[j], cells[i]]
  }

  const boxes = []
  for (let i = 0; i < n; i++) {
    const cell = cells[i]
    const col = cell % cols
    const row = Math.floor(cell / cols)
    // x range keeps the grown pill GAP from the cell sides; y range leaves FLOAT_PX above for the float and growY for the scale
    const minX = col * cellW + GAP + growX
    const maxX = (col + 1) * cellW - GAP - growX - w
    const minY = row * cellH + GAP + FLOAT_PX + growY
    const maxY = (row + 1) * cellH - GAP - BALLOON_H
    const x = minX + Math.max(0, maxX - minX) * rand()
    const y = minY + Math.max(0, maxY - minY) * rand()
    boxes.push({ x, y, w, h: BALLOON_H })
  }
  return { width: W, height: rows * cellH, cols, rows, boxes }
}

/** True when two boxes share any area (touching edges do not count). */
export function boxesIntersect(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}
