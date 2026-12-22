// Word Search selection rules, kept free of React so they can be tested on their own.
//
// The gestures match Word Snake: drag across letters, or tap letters one at a time, and a tap on the last letter takes it
// back. The difference is that a word search word is a straight line, so the selection always snaps to a row, a column
// or a diagonal running from its first letter.

export const sameCell = (a, b) => !!a && !!b && a.row === b.row && a.col === b.col

/** Is `b` on a row, column or diagonal through `a` (and not `a` itself)? */
export function inLine(a, b) {
  if (!a || !b || sameCell(a, b)) return false
  const dr = Math.abs(b.row - a.row)
  const dc = Math.abs(b.col - a.col)
  return dr === 0 || dc === 0 || dr === dc
}

/**
 * The straight run of cells from `start` toward `end`. When `end` is not exactly on a line through `start` (a drag that
 * wanders), it snaps to the nearest of the eight directions, and the run stops at the edge of the grid.
 */
export function lineCells(start, end, rows, cols) {
  if (!start) return []
  if (!end || sameCell(start, end)) return [start]
  const dr = end.row - start.row
  const dc = end.col - start.col
  const angle = Math.round(Math.atan2(dr, dc) / (Math.PI / 4)) * (Math.PI / 4)
  const sr = Math.round(Math.sin(angle))
  const sc = Math.round(Math.cos(angle))
  const steps = sr !== 0 && sc !== 0 ? Math.round((Math.abs(dr) + Math.abs(dc)) / 2) : Math.max(Math.abs(dr), Math.abs(dc))
  const cells = []
  for (let i = 0; i <= steps; i++) {
    const cell = { row: start.row + i * sr, col: start.col + i * sc }
    if (cell.row < 0 || cell.col < 0 || cell.row >= rows || cell.col >= cols) break
    cells.push(cell)
  }
  return cells
}

/**
 * Pointer down (or a tap) on `cell`:
 *  - nothing selected: it becomes the first letter;
 *  - the last selected letter: kept for now, and taken back if the press ends without a drag;
 *  - a letter in line with the first one: the selection runs from the first letter to it (tap letters one by one, or tap
 *    the first and then the last letter);
 *  - anywhere else: a new word starts there.
 */
export function pressCell(sel, cell, rows, cols) {
  const last = sel[sel.length - 1]
  if (sel.length === 0) return { sel: [cell], tapUndo: false }
  if (sameCell(last, cell)) return { sel, tapUndo: true }
  if (inLine(sel[0], cell)) return { sel: lineCells(sel[0], cell, rows, cols), tapUndo: false }
  return { sel: [cell], tapUndo: false }
}

/** Pointer moves onto `cell` while pressed: a drag always runs from the letter where the press began. */
export function dragTo(origin, cell, rows, cols) {
  return lineCells(origin, cell, rows, cols)
}

/** End of a press: a drag is a finished attempt; a tap keeps the selection (or takes back the last letter). */
export function releaseGesture(sel, { moved, tapUndo }) {
  if (moved) return { sel, check: 'commit' }
  if (tapUndo) return { sel: sel.slice(0, -1), check: 'none' }
  return { sel, check: 'auto' }
}

export const spell = (grid, sel) => sel.map((c) => String(grid[c.row]?.[c.col] || '').toUpperCase()).join('')

/**
 * Check a selection against the words still to find. A word may be read either way along its line.
 * 'commit' (after a drag): found, or wrong when 3+ letters long. 'auto' (after a tap): found if it spells a word, wrong
 * once it is longer than any word left, otherwise keep going.
 */
export function checkSelection(grid, sel, words, found, how) {
  const spelled = spell(grid, sel)
  const reversed = spelled.split('').reverse().join('')
  const left = words.filter((w) => !found.includes(w))
  const match = sel.length >= 2 ? left.find((w) => w === spelled || w === reversed) : null
  if (match) return { status: 'found', word: match }
  if (how === 'commit') return { status: spelled.length >= 3 ? 'wrong' : 'clear' }
  const longest = Math.max(0, ...left.map((w) => w.length))
  return spelled.length > longest ? { status: 'wrong' } : { status: 'pending' }
}

/** Letters that could extend the selection (dashed outline): any neighbour of a single letter, then the next one along the line. */
export function nextCells(sel, rows, cols) {
  const inGrid = (c) => c.row >= 0 && c.col >= 0 && c.row < rows && c.col < cols
  if (sel.length === 0) return []
  const last = sel[sel.length - 1]
  if (sel.length === 1) {
    const out = []
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const c = { row: last.row + dr, col: last.col + dc }
      if ((dr || dc) && inGrid(c)) out.push(c)
    }
    return out
  }
  const prev = sel[sel.length - 2]
  const next = { row: last.row + (last.row - prev.row), col: last.col + (last.col - prev.col) }
  return inGrid(next) ? [next] : []
}
