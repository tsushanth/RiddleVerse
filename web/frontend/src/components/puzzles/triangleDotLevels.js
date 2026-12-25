// Triangle Dot Memory: what each level (Easy..Master) plays. Pure, so node:test can check it.
//
// The page stores the chosen level as a number 1..5 (DifficultySelector) and puts that number on the puzzle it builds
// in the browser. The old generator compared it with 'easy' / 'hard', so every level fell through to the medium board
// (4 rows, 4 dots). levelIndex accepts the number, a numeric string and the labels a server row may carry.
//
// The Android game of this name is a different game (red-dot position n-back; only its question count grows by level),
// so there is no phone scheme to copy for rows and dots.

export const TRIANGLE_LEVELS = [
  { name: 'Easy', rows: 3, dots: 3, memorizeSeconds: 4, recallSeconds: 45 },
  { name: 'Medium', rows: 4, dots: 5, memorizeSeconds: 5, recallSeconds: 50 },
  { name: 'Hard', rows: 5, dots: 7, memorizeSeconds: 6, recallSeconds: 60 },
  { name: 'Expert', rows: 6, dots: 9, memorizeSeconds: 7, recallSeconds: 70 },
  { name: 'Master', rows: 7, dots: 12, memorizeSeconds: 8, recallSeconds: 80 },
]

const LABELS = { easy: 0, medium: 1, mixed: 1, hard: 2, expert: 3, master: 4 }

/** 0..4 for a puzzle's difficulty: number 1..5, '1'..'5', or a label. Anything else is Medium. */
export function levelIndex(difficulty) {
  if (typeof difficulty === 'number' && Number.isFinite(difficulty)) return Math.min(4, Math.max(0, Math.round(difficulty) - 1))
  if (typeof difficulty === 'string') {
    const s = difficulty.trim().toLowerCase()
    if (/^\d+$/.test(s)) return Math.min(4, Math.max(0, parseInt(s, 10) - 1))
    if (s in LABELS) return LABELS[s]
  }
  return 1
}

export function levelConfig(difficulty) {
  return TRIANGLE_LEVELS[levelIndex(difficulty)]
}

/** 'm:ss' for PuzzleTimer. */
export function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function generateTrianglePositions(rows) {
  const positions = []
  let id = 0
  for (let row = 0; row < rows; row++) {
    const offsetX = (rows - 1 - row) * 25 // centre the row
    for (let col = 0; col <= row; col++) positions.push({ id: id++, row, col, x: offsetX + col * 50, y: row * 45 })
  }
  return positions
}

/** A fresh board for the level. `random` is injectable for tests. */
export function generateTrianglePuzzle(difficulty, random = Math.random) {
  const cfg = levelConfig(difficulty)
  const positions = generateTrianglePositions(cfg.rows)
  const filled = new Set()
  const want = Math.min(cfg.dots, positions.length)
  while (filled.size < want) filled.add(Math.floor(random() * positions.length))
  return {
    puzzleId: `local-tridot-${Date.now()}`,
    puzzleType: 'triangledotmemory',
    question: JSON.stringify({ rows: cfg.rows, positions, filled: [...filled] }),
    answer: JSON.stringify([...filled].sort((a, b) => a - b)),
    timer: clock(cfg.recallSeconds),
    difficulty,
  }
}
