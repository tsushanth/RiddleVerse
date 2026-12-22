// Where the Pop the Antonyms balloons sit. Each balloon gets its own grid cell and a small random offset inside that cell,
// so no two balloons can ever overlap (matching pairs included) and every balloon stays inside the play area, at any width.
// Same idea as the phone (AntonymBalloonPuzzleScreen.kt: a grid that always fits the area). The old web layout picked
// random percent positions with no collision check, so balloons, and often both words of a pair, were stacked on each other.
//
// The box returned for a balloon covers the whole tappable button (the pill and its string), with room kept in the cell for
// the float animation (it rises `float` px) and for the selected pill growing by SELECT_SCALE.
//
// With a height limit (the room left above a phone's bottom nav) the layout tries the sizes in SIZES in order, largest first,
// and takes the first that fits with balloons at least MIN_READABLE_W wide: a Hard round (16 balloons) stays on one phone
// screen. With no size fitting, it takes the shortest layout and the page scrolls.

export const SELECT_SCALE = 1.1 // the selected pill is drawn at 110%
export const MAX_BALLOON_W = 150
export const MIN_READABLE_W = 72 // narrower than this and long words no longer fit a pill

// gap: minimum space between a balloon and its cell edge (so 2 * gap between balloons); float: how far the float animation
// lifts a balloon; jitterY: extra cell height for a random vertical offset; minCell: narrowest cell for this size
export const SIZES = [
  { name: 'normal', pillH: 48, stringH: 20, gap: 6, float: 8, jitterY: 14, minCell: 90 },
  { name: 'medium', pillH: 40, stringH: 12, gap: 5, float: 6, jitterY: 6, minCell: 80 },
  { name: 'compact', pillH: 34, stringH: 6, gap: 5, float: 3, jitterY: 0, minCell: 64 },
  { name: 'tight', pillH: 30, stringH: 4, gap: 5, float: 3, jitterY: 0, minCell: 64 },
]
const NORMAL = SIZES[0]

// Kept for callers that read the normal size directly
export const GAP = NORMAL.gap
export const FLOAT_PX = NORMAL.float
export const PILL_H = NORMAL.pillH
export const STRING_H = NORMAL.stringH
export const BALLOON_H = NORMAL.pillH + NORMAL.stringH
export const MIN_CELL_W = NORMAL.minCell
export const JITTER_Y = NORMAL.jitterY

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

/** Columns for `count` balloons in an area `width` px wide: as many as fit at `minCell`, at most a balanced grid. */
export function columnsFor(count, width, minCell = MIN_CELL_W) {
  if (count <= 0) return 1
  const fit = Math.max(1, Math.floor(width / minCell))
  const balanced = Math.ceil(Math.sqrt(count * 1.2)) // 8 -> 4 x 2, 12 -> 4 x 3, 16 -> 5 x 4 on a wide screen
  return Math.max(1, Math.min(fit, balanced, count))
}

function balloonW(cellW, size) {
  return Math.max(0, Math.min(MAX_BALLOON_W, (cellW - 2 * size.gap) / SELECT_SCALE))
}

function cellHeight(size) {
  const growY = (size.pillH * (SELECT_SCALE - 1)) / 2
  return size.pillH + size.stringH + 2 * size.gap + size.float + 2 * growY + size.jitterY
}

/** Size and column count for `n` balloons in `width` px, within `maxHeight` px when given. */
export function chooseGrid(n, width, maxHeight) {
  const base = { size: NORMAL, cols: columnsFor(n, width) }
  if (!(maxHeight > 0) || n <= 0) return base
  const rowsH = (size, cols) => Math.ceil(n / cols) * cellHeight(size)
  if (rowsH(base.size, base.cols) <= maxHeight) return base
  let shortest = null
  for (const size of SIZES) {
    const maxCols = Math.max(1, Math.min(n, Math.floor(width / size.minCell)))
    // fewest columns first (the widest balloons that fit the height), never fewer than the unlimited layout uses
    for (let cols = Math.min(base.cols, maxCols); cols <= maxCols; cols++) {
      const h = rowsH(size, cols)
      if (!shortest || h < shortest.h) shortest = { size, cols, h }
      if (h <= maxHeight && balloonW(width / cols, size) >= MIN_READABLE_W) return { size, cols }
    }
  }
  return { size: shortest.size, cols: shortest.cols }
}

/**
 * Lay out `count` balloons in an area `width` px wide, at most `maxHeight` px tall when it can be done with readable balloons.
 * Returns { width, height, cols, rows, size, boxes: [{ x, y, w, h }] }: px from the area's top-left; the area must be `height`
 * tall; `size` is the entry of SIZES used (pill and string heights for drawing).
 * Balloon i goes to cell order[i], where order is a seeded shuffle of the cells, so the free cells of a grid that does not
 * fill its last row are spread out rather than all at the end.
 */
export function layoutBalloons(count, width, seed = 1, maxHeight = 0) {
  const n = Math.max(0, count | 0)
  const W = Math.max(0, width)
  const { size, cols } = chooseGrid(n, W, maxHeight)
  const rows = Math.max(1, Math.ceil(n / cols))
  const cellW = W / cols
  // the pill may grow to SELECT_SCALE when selected: keep that grown pill inside the cell's gap margin
  const w = balloonW(cellW, size)
  const h = size.pillH + size.stringH
  const growX = (w * (SELECT_SCALE - 1)) / 2
  const growY = (size.pillH * (SELECT_SCALE - 1)) / 2
  const cellH = cellHeight(size)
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
    // x range keeps the grown pill `gap` from the cell sides; y range leaves `float` above for the float and growY for the scale
    const minX = col * cellW + size.gap + growX
    const maxX = (col + 1) * cellW - size.gap - growX - w
    const minY = row * cellH + size.gap + size.float + growY
    const maxY = (row + 1) * cellH - size.gap - h
    const x = minX + Math.max(0, maxX - minX) * rand()
    const y = minY + Math.max(0, maxY - minY) * rand()
    boxes.push({ x, y, w, h })
  }
  return { width: W, height: rows * cellH, cols, rows, size, boxes }
}

/** Font size (px) that fits `word` on one line of a pill `w` px wide, between 9 and 14. */
export function fontPxFor(word, w) {
  const len = Math.max(1, String(word).length)
  return Math.max(9, Math.min(14, Math.floor((w - 8) / (len * 0.62))))
}

/** True when two boxes share any area (touching edges do not count). */
export function boxesIntersect(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}
