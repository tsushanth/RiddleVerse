// Number Sum: what each level (Easy..Master) plays, and the browser generator. Pure, so node:test can check it.
// The server has no rows for this game, so every round is generated here from the level the page puts on the puzzle
// (a number 1..5). The old generator only knew 'easy' / 'medium' / 'hard' strings, so every level got the medium board.

import { levelIndex } from '../../utils/puzzleLevel.js'

// count: numbers on the board; max: largest number; pick: how many of them make the target
export const NUMBER_SUM_LEVELS = [
  { name: 'Easy', count: 5, max: 15, pick: 2, timer: '1:00' },
  { name: 'Medium', count: 7, max: 30, pick: 3, timer: '0:50' },
  { name: 'Hard', count: 9, max: 50, pick: 4, timer: '0:45' },
  { name: 'Expert', count: 10, max: 75, pick: 4, timer: '0:45' },
  { name: 'Master', count: 12, max: 99, pick: 5, timer: '0:45' },
]

export const numberSumLevel = (difficulty) => NUMBER_SUM_LEVELS[levelIndex(difficulty)]

/** A fresh round for the level. `random` is injectable for tests. */
export function generateNumberSum(difficulty, random = Math.random) {
  const cfg = numberSumLevel(difficulty)
  const picked = []
  for (let i = 0; i < cfg.pick; i++) picked.push(Math.floor(random() * cfg.max) + 1)
  const target = picked.reduce((a, b) => a + b, 0)

  // Fill the rest with other numbers (any subset that hits the target also counts: the game checks the sum)
  const numbers = [...picked]
  while (numbers.length < cfg.count) {
    const n = Math.floor(random() * cfg.max) + 1
    if (!numbers.includes(n)) numbers.push(n)
  }
  for (let i = numbers.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[numbers[i], numbers[j]] = [numbers[j], numbers[i]]
  }

  return {
    puzzleId: `local-numsum-${Date.now()}`,
    puzzleType: 'numbersum',
    question: JSON.stringify({ numbers, target }),
    answer: JSON.stringify([...picked].sort((a, b) => a - b)),
    hint: `Find ${cfg.pick} numbers that add up to ${target}`,
    timer: cfg.timer,
    difficulty,
  }
}
