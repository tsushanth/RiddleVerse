// Symmetry: what each level (Easy..Master) plays, and the browser generator. Pure, so node:test can check it.
// The server has no rows for this game, so every round is generated here from the level the page puts on the puzzle
// (a number 1..5). The old generator only knew 'easy' / 'hard' strings, so every level got the medium 5x5 board.

import { levelIndex } from '../../utils/puzzleLevel.js'

// size: the full pattern is size x size; flips: cells changed in each wrong option (fewer = harder to spot)
export const SYMMETRY_LEVELS = [
  { name: 'Easy', size: 4, flips: 2, timer: '0:30' },
  { name: 'Medium', size: 5, flips: 1, timer: '0:25' },
  { name: 'Hard', size: 6, flips: 1, timer: '0:20' },
  { name: 'Expert', size: 7, flips: 1, timer: '0:20' },
  { name: 'Master', size: 8, flips: 1, timer: '0:20' },
]

export const symmetryLevel = (difficulty) => SYMMETRY_LEVELS[levelIndex(difficulty)]

const halfWidth = (size) => Math.ceil(size / 2)

export function generateHalf(size, random = Math.random) {
  const grid = []
  for (let r = 0; r < size; r++) {
    const row = []
    for (let c = 0; c < halfWidth(size); c++) row.push(random() > 0.5)
    grid.push(row)
  }
  return grid
}

/** The full pattern: the left half, then its mirror (an odd size shares the centre column). */
export function mirrorGrid(halfGrid, size) {
  return halfGrid.map((row) => {
    const full = [...row]
    for (let c = halfWidth(size) - 1 - (size % 2 === 0 ? 0 : 1); c >= 0; c--) full.push(row[c])
    return full
  })
}

/** A copy with `flips` different cells changed, so a wrong option can never equal the right one. */
export function corruptGrid(grid, flips, random = Math.random) {
  const result = grid.map((r) => [...r])
  const cols = result[0].length
  const done = new Set()
  while (done.size < Math.min(flips, result.length * cols)) {
    const cell = Math.floor(random() * result.length * cols)
    if (done.has(cell)) continue
    done.add(cell)
    const r = Math.floor(cell / cols)
    const c = cell % cols
    result[r][c] = !result[r][c]
  }
  return result
}

function shuffled(list, random) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** A fresh round for the level: the left half and four options, option id 0 the right one. `random` is injectable. */
export function generateSymmetry(difficulty, random = Math.random) {
  const cfg = symmetryLevel(difficulty)
  const half = generateHalf(cfg.size, random)
  const correctMirror = mirrorGrid(half, cfg.size)
  const options = [correctMirror]
  for (let i = 0; i < 3; i++) options.push(corruptGrid(correctMirror, cfg.flips, random))
  return {
    puzzleId: `local-sym-${Date.now()}`,
    puzzleType: 'symmetry',
    question: JSON.stringify({ size: cfg.size, half, options: shuffled(options.map((grid, id) => ({ grid, id })), random) }),
    answer: '0', // The option with id 0 is always correct
    timer: cfg.timer,
    difficulty,
  }
}
