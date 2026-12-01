// Pure logic for the Word Snake puzzle (no React, no DOM): puzzle parsing, the Easy layout, the
// "show the words" preference, selection gestures and hints. Kept separate so node:test can cover it.

// ---------------------------------------------------------------------------
// Difficulty
// ---------------------------------------------------------------------------

/** 'easy' | 'medium' | 'hard' from whatever the puzzle row carries (string or level number). */
export function difficultyKey(puzzle) {
  const d = puzzle?.difficulty
  if (d === 1 || d === '1') return 'easy'
  if (d === 2 || d === '2') return 'medium'
  if (d === 3 || d === '3') return 'hard'
  const s = String(d || '').toLowerCase()
  return s === 'easy' || s === 'medium' || s === 'hard' ? s : 'medium'
}

/** Countdown when the puzzle row has no timer of its own. Easy gets more time; the others are unchanged. */
export function defaultTimer(difficulty) {
  return difficulty === 'easy' ? '4:00' : '3:00'
}

// ---------------------------------------------------------------------------
// "Show the words" preference (remembered per browser, optional)
// ---------------------------------------------------------------------------

export const MODE_STORAGE_KEY = 'rv_wordsnake_word_list_mode'
export const MODE_SHOW = 'show'
export const MODE_CLUES = 'clues'

/** Default: the words are shown on Easy, clues only on Medium and Hard. */
export function defaultMode(difficulty) {
  return difficulty === 'easy' ? MODE_SHOW : MODE_CLUES
}

function safeStorage(storage) {
  if (storage !== undefined) return storage
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

/** Saved choice, or null when nothing valid is saved (missing, corrupt, or storage unavailable). */
export function readSavedMode(storage) {
  try {
    const s = safeStorage(storage)
    const v = s?.getItem(MODE_STORAGE_KEY)
    return v === MODE_SHOW || v === MODE_CLUES ? v : null
  } catch { return null }
}

export function saveMode(mode, storage) {
  if (mode !== MODE_SHOW && mode !== MODE_CLUES) return false
  try {
    const s = safeStorage(storage)
    if (!s) return false
    s.setItem(MODE_STORAGE_KEY, mode)
    return true
  } catch { return false }
}

/** The saved preference overrides the per-difficulty default. */
export function resolveMode(difficulty, storage) {
  return readSavedMode(storage) || defaultMode(difficulty)
}

// ---------------------------------------------------------------------------
// Puzzle data
// ---------------------------------------------------------------------------

export function parsePuzzle(puzzle) {
  let q = {}
  try { q = typeof puzzle?.question === 'string' ? JSON.parse(puzzle.question) : puzzle?.question || {} } catch { q = {} }
  const grid = Array.isArray(q.grid) ? q.grid.map((row) => row.map((l) => String(l || '').toUpperCase())) : []
  const words = (Array.isArray(q.words) ? q.words : []).map((w) => ({
    word: String(w.word || '').toUpperCase(),
    clue: w.clue || '',
    path: Array.isArray(w.path) ? w.path : [],
  })).filter((w) => w.word)
  return { grid, words }
}

/** A clue that is only the word again ("Find: START") or that contains the word gives the answer away. */
export function clueGivesAwayWord(w) {
  const clue = String(w.clue || '').toUpperCase()
  return clue.startsWith('FIND:') || (w.word.length >= 3 && clue.includes(w.word))
}

export function lettersLabel(n) {
  return `${n} ${n === 1 ? 'letter' : 'letters'}`
}

// ---------------------------------------------------------------------------
// Easy layout
// ---------------------------------------------------------------------------
// The stored Easy puzzles are 6x6 grids with 5 words of 5-6 letters whose paths wander in every
// orthogonal direction, backwards included (see the PR for the measurements). Easy is therefore laid out again
// when the puzzle is opened: same words and clues, at most EASY_MAX_WORDS of them, every path
// running only to the right and downwards with at most one bend. The layout is seeded by the puzzle id so
// everyone who plays the daily puzzle sees the same grid. Medium and Hard are never re-laid out.

export const EASY_MAX_WORDS = 4
export const EASY_MAX_BENDS = 1

function hashSeed(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export function rngFor(seedStr) {
  let a = hashSeed(String(seedStr))
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const keyOf = (r, c) => `${r},${c}`

/** Candidate paths for a word of length n: straight right, straight down, or one right-then-down / down-then-right bend. */
function shapesFor(n, size, rand) {
  const shapes = []
  const push = (cells) => shapes.push(cells)
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    if (c + n <= size) push(Array.from({ length: n }, (_, i) => [r, c + i]))
    if (r + n <= size) push(Array.from({ length: n }, (_, i) => [r + i, c]))
    for (let k = 1; k <= n - 2; k++) { // k = index of the bend cell, so both legs have at least one step
      // right k steps, then down
      if (c + k < size && r + (n - 1 - k) < size) {
        push([...Array.from({ length: k + 1 }, (_, i) => [r, c + i]), ...Array.from({ length: n - 1 - k }, (_, i) => [r + 1 + i, c + k])])
      }
      // down k steps, then right
      if (r + k < size && c + (n - 1 - k) < size) {
        push([...Array.from({ length: k + 1 }, (_, i) => [r + i, c]), ...Array.from({ length: n - 1 - k }, (_, i) => [r + k, c + 1 + i])])
      }
    }
  }
  // Fisher-Yates with the seeded rng
  for (let i = shapes.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shapes[i], shapes[j]] = [shapes[j], shapes[i]]
  }
  // Half the words try a straight line first, half try a bend first: a mix, with the bend still easy to follow.
  const straight = shapes.filter((s) => bendsOf(s) === 0)
  const bent = shapes.filter((s) => bendsOf(s) > 0)
  return rand() < 0.5 ? [...straight, ...bent] : [...bent, ...straight]
}

export function bendsOf(cells) {
  let bends = 0
  for (let i = 2; i < cells.length; i++) {
    const d1 = [cells[i - 1][0] - cells[i - 2][0], cells[i - 1][1] - cells[i - 2][1]]
    const d2 = [cells[i][0] - cells[i - 1][0], cells[i][1] - cells[i - 1][1]]
    if (d1[0] !== d2[0] || d1[1] !== d2[1]) bends++
  }
  return bends
}

/**
 * Lay `words` out on a size x size grid with right/down paths and at most EASY_MAX_BENDS bends. Returns
 * { grid, words: [{word, clue, path:[{row,col}]}] } or null when the words cannot all be placed.
 */
export function layoutEasy(words, size, seed) {
  const rand = rngFor(seed)
  const order = [...words].sort((a, b) => b.word.length - a.word.length)
  if (order.some((w) => w.word.length > size || w.word.length < 2)) return null

  for (let attempt = 0; attempt < 60; attempt++) {
    const used = new Map() // cell -> letter
    const placed = []
    let ok = true
    for (const w of order) {
      const n = w.word.length
      let done = false
      const shapes = shapesFor(n, size, rand)
      for (const cells of shapes) {
        if (bendsOf(cells) > EASY_MAX_BENDS) continue
        if (cells.some(([r, c]) => used.has(keyOf(r, c)))) continue
        cells.forEach(([r, c], i) => used.set(keyOf(r, c), w.word[i]))
        placed.push({ ...w, path: cells.map(([row, col]) => ({ row, col })) })
        done = true
        break
      }
      if (!done) { ok = false; break }
    }
    if (!ok) continue

    // Fill: letters that are not the first letter of any word, so a first letter always marks a real start.
    const firsts = new Set(order.map((w) => w.word[0]))
    let pool = 'ABCDEFGHIJKLMNOPRSTUWY'.split('').filter((l) => !firsts.has(l))
    if (pool.length < 8) pool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
    const grid = Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => used.get(keyOf(r, c)) || pool[Math.floor(rand() * pool.length)]))
    // Keep the puzzle's own word order for the list.
    const byWord = new Map(placed.map((p) => [p.word, p]))
    return { grid, words: words.map((w) => byWord.get(w.word)).filter(Boolean) }
  }
  return null
}

/** Which words an Easy puzzle keeps: at most EASY_MAX_WORDS, preferring the shortest, in their original order. */
export function pickEasyWords(words, max = EASY_MAX_WORDS) {
  if (words.length <= max) return words
  const keep = new Set([...words].map((w, i) => ({ w, i })).sort((a, b) => a.w.word.length - b.w.word.length || a.i - b.i).slice(0, max).map((x) => x.i))
  return words.filter((_, i) => keep.has(i))
}

/**
 * The grid and words the component plays with. Easy is re-laid out (see above); Medium, Hard and any
 * puzzle that cannot be laid out are returned exactly as stored.
 */
export function preparePuzzle(puzzle) {
  const { grid, words } = parsePuzzle(puzzle)
  const difficulty = difficultyKey(puzzle)
  if (difficulty === 'easy' && grid.length > 0 && words.length > 0) {
    const size = grid.length
    const picked = pickEasyWords(words)
    const laid = layoutEasy(picked, size, puzzle?.puzzleId || picked.map((w) => w.word).join('-'))
    if (laid) return { grid: laid.grid, words: laid.words, difficulty, relaid: true }
  }
  return { grid, words, difficulty, relaid: false }
}

// ---------------------------------------------------------------------------
// Selection gestures: drag (press, move, release) and tap (tap one letter at a time)
// ---------------------------------------------------------------------------

export const sameCell = (a, b) => !!a && !!b && a.row === b.row && a.col === b.col
export const isAdjacent = (a, b) => !!a && !!b && Math.abs(a.row - b.row) <= 1 && Math.abs(a.col - b.col) <= 1 && !sameCell(a, b)
export const includesCell = (sel, cell) => sel.some((s) => sameCell(s, cell))

export function spell(grid, sel) {
  return sel.map((c) => grid[c.row]?.[c.col] || '').join('').toUpperCase()
}

/** Pointer goes down on `cell`. Returns the new selection and whether a release without movement should undo the last letter. */
export function pressCell(sel, cell) {
  const last = sel[sel.length - 1]
  if (sel.length === 0) return { sel: [cell], tapUndo: false }
  if (sameCell(last, cell)) return { sel, tapUndo: true } // tap on the last letter takes it back
  if (isAdjacent(last, cell) && !includesCell(sel, cell)) return { sel: [...sel, cell], tapUndo: false }
  return { sel: [cell], tapUndo: false } // anywhere else starts a new word
}

/** Pointer moves onto `cell` while pressed: extend to a neighbour, or step back onto the previous letter. */
export function enterCell(sel, cell) {
  const last = sel[sel.length - 1]
  if (!last || sameCell(last, cell)) return sel
  if (sel.length >= 2 && sameCell(sel[sel.length - 2], cell)) return sel.slice(0, -1)
  if (isAdjacent(last, cell) && !includesCell(sel, cell)) return [...sel, cell]
  return sel
}

/** Pointer released. `moved`: it crossed into another letter. Returns the selection to keep and how to check it. */
export function releaseGesture(sel, { moved, tapUndo }) {
  if (moved) return { sel, check: 'commit' } // a drag is a finished attempt
  if (tapUndo) return { sel: sel.slice(0, -1), check: 'none' }
  return { sel, check: 'auto' } // a tap keeps the selection and checks it only if it already spells a word
}

/**
 * Check a selection against the words still to find.
 * 'commit': a finished drag: found, or wrong when it is 3+ letters long.
 * 'auto': after a tap: found if it spells a word, wrong once it is longer than any remaining word, else keep going.
 */
export function checkSelection(grid, sel, words, foundWords, how) {
  const spelled = spell(grid, sel)
  const match = words.find((w) => w.word === spelled && !foundWords.includes(w.word))
  if (match) return { status: 'found', word: match.word }
  if (how === 'commit') return { status: spelled.length >= 3 ? 'wrong' : 'clear' }
  const longest = Math.max(0, ...words.filter((w) => !foundWords.includes(w.word)).map((w) => w.word.length))
  return spelled.length > longest ? { status: 'wrong' } : { status: 'pending' }
}

/** Cells that could extend the current selection (shown with a dashed outline). */
export function nextCells(sel, rows, cols) {
  const last = sel[sel.length - 1]
  if (!last) return []
  const out = []
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const cell = { row: last.row + dr, col: last.col + dc }
    if ((dr || dc) && cell.row >= 0 && cell.col >= 0 && cell.row < rows && cell.col < cols && !includesCell(sel, cell)) out.push(cell)
  }
  return out
}

// ---------------------------------------------------------------------------
// Hints (free: Word Snake has no hint cost and scoring is the same +10 for finishing the puzzle)
// ---------------------------------------------------------------------------

/** The word a hint should mark next: the first unfound word after the one hinted last, wrapping round. */
export function nextHintWord(words, foundWords, lastHinted) {
  const open = words.filter((w) => !foundWords.includes(w.word))
  if (open.length === 0) return null
  if (!lastHinted) return open[0].word
  const i = open.findIndex((w) => w.word === lastHinted)
  return open[(i + 1) % open.length].word
}

/** Where a word starts: the first cell of its stored path when that cell holds its first letter, else the first such letter on the grid. */
export function startCellFor(grid, word) {
  const p = word.path?.[0]
  if (p && grid[p.row]?.[p.col] === word.word[0]) return { row: p.row, col: p.col }
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) if (grid[r][c] === word.word[0]) return { row: r, col: c }
  return null
}
