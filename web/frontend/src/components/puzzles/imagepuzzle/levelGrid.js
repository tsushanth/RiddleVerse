// Board size per level for the image puzzle. Stored puzzles come in three sizes (easy 2x2, medium 3x3, hard 4x4) and the page
// asks for 'hard' on levels 3, 4 and 5, so Expert and Master would show the same 4x4 board as Hard. The pieces are slices of
// one picture and the answer is checked on this device (pieces back in order), so the same picture can be cut finer:
// Expert 5x5, Master 6x6. The time limit grows with the piece count.

export const LEVEL_GRID = { 4: 5, 5: 6 }

/** The grid this level asks for, or null to keep the puzzle's own. */
export function levelGridSize(level) {
  return LEVEL_GRID[level] || null
}

/** Time limit (ms, whole seconds) for a board of `grid` cut from a puzzle whose own board is `baseGrid`. */
export function scaledTimeLimit(baseMs, baseGrid, grid) {
  const base = Number(baseMs) > 0 ? Number(baseMs) : 140000
  const from = Number(baseGrid) > 0 ? Number(baseGrid) : grid
  return Math.round((base * (grid * grid)) / (from * from) / 1000) * 1000
}

/** The puzzle as the page should show it at this level (the same object when the level keeps the stored board). */
export function withLevelGrid(puzzle, level) {
  const grid = levelGridSize(level)
  if (!puzzle || !grid) return puzzle
  // the stored hint names the stored piece count ("Assemble 16 pieces ...")
  const hint = typeof puzzle.hint === 'string' ? puzzle.hint.replace(/\b\d+ pieces\b/, `${grid * grid} pieces`) : puzzle.hint
  return { ...puzzle, levelGridSize: grid, hint }
}
