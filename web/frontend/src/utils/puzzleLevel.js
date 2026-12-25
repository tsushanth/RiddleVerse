// The chosen level of a puzzle, whatever form it arrives in.
//
// The puzzle page stores the level as a number 1..5 (DifficultySelector) and puts that number on the puzzle it builds in
// the browser; server rows carry a label ('easy', 'Easy', 'hard', ...). Generators that compared the value with 'easy' /
// 'hard' never matched a number, so every level fell through to the medium settings (Triangle Dot Memory #411, then
// Number Sum, Symmetry and Context Switch). Pure, so node:test can check it.

export const LEVEL_KEYS = ['easy', 'medium', 'hard', 'expert', 'master']

const LABELS = { easy: 0, medium: 1, mixed: 1, hard: 2, expert: 3, master: 4 }

/** 0..4 for a puzzle's difficulty: number 1..5, '1'..'5', or a label (any case). Anything else is Medium (1). */
export function levelIndex(difficulty) {
  if (typeof difficulty === 'number' && Number.isFinite(difficulty)) return Math.min(4, Math.max(0, Math.round(difficulty) - 1))
  if (typeof difficulty === 'string') {
    const s = difficulty.trim().toLowerCase()
    if (/^\d+$/.test(s)) return Math.min(4, Math.max(0, parseInt(s, 10) - 1))
    if (s in LABELS) return LABELS[s]
  }
  return 1
}

/** 'easy' | 'medium' | 'hard' | 'expert' | 'master'. */
export const levelKey = (difficulty) => LEVEL_KEYS[levelIndex(difficulty)]

/**
 * 'easy' | 'medium' | 'hard' for the older in-browser generators that only know three tiers (Average, Division, ...).
 * They compared the value with 'easy' / 'hard', so the page's number levels 1..5 all fell through to medium; Expert and
 * Master now play the hard settings.
 */
export const tierKey = (difficulty) => ['easy', 'medium', 'hard'][Math.min(2, levelIndex(difficulty))]

/**
 * The puzzle with the level the player chose (1..5) as `level`, unless it already carries one. Stored rows exist only as
 * easy / medium / hard, so Expert and Master are served Hard rows whose `difficulty` says 'hard'; games that read
 * `puzzle.level ?? puzzle.difficulty` (Memory Previous Pair, Color Match, Symbol Swipe, picture games, ...) then played Hard.
 */
export function withChosenLevel(puzzle, level) {
  if (!puzzle || typeof puzzle !== 'object' || puzzle.level != null || level == null) return puzzle
  return { ...puzzle, level }
}
