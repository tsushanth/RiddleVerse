// Pure crossword model: turns a stored puzzle into cells, numbered words and a solution.
// No React, no DOM, so it can be unit tested and shared by the component and its state reducer.
//
// Two stored shapes are understood:
//  A. What the backend generator actually writes (and what the Android and iOS apps read):
//       { matrix, width, height, words: [{ word, hint, startX, startY, direction: 'horizontal'|'vertical', length }] }
//     Cells outside every word are blank ('_'); the clue is word.hint.
//  B. The older web-only shape: { matrix|grid (with '#' or '.' for blocks), acrossClues|across, downClues|down }
//     where a clue is a string ("1. text") or { number, clue }. Words are found by scanning the grid.

export const ACROSS = 'across'
export const DOWN = 'down'

const letterOf = (v) => {
  const s = String(v ?? '').toUpperCase()
  return /^[A-Z]$/.test(s) ? s : ''
}
const keyOf = (r, c) => `${r}-${c}`
export const cellKey = keyOf

const isBlockChar = (v) => v === '#' || v === '.' || v === null || v === undefined

function dirOf(d) {
  const s = String(d || '').toLowerCase()
  if (s === 'horizontal' || s === 'across' || s === 'h' || s === 'a') return ACROSS
  if (s === 'vertical' || s === 'down' || s === 'v' || s === 'd') return DOWN
  return null
}

/** Shape A: words carry their own start cell, direction and clue. */
function wordDefsFromWords(parsed) {
  const raw = parsed.words
  if (!Array.isArray(raw) || raw.length === 0) return null
  const defs = []
  for (const w of raw) {
    if (!w || typeof w !== 'object') return null
    const answer = String(w.word ?? w.answer ?? '').toUpperCase().replace(/[^A-Z]/g, '')
    const x = Number(w.startX ?? w.col ?? w.x)
    const y = Number(w.startY ?? w.row ?? w.y)
    const dir = dirOf(w.direction)
    if (!answer || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || !dir) return null
    const cells = []
    for (let i = 0; i < answer.length; i++) cells.push(dir === ACROSS ? [y, x + i] : [y + i, x])
    defs.push({ dir, cells, answer, clue: String(w.hint ?? w.clue ?? '').trim() })
  }
  let rows = Number(parsed.height) || 0
  let cols = Number(parsed.width) || 0
  const m = parsed.matrix || parsed.grid
  if (Array.isArray(m)) {
    rows = Math.max(rows, m.length)
    for (const row of m) if (Array.isArray(row)) cols = Math.max(cols, row.length)
  }
  for (const d of defs) for (const [r, c] of d.cells) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1) }
  const solution = Array.from({ length: rows }, () => Array(cols).fill(''))
  const white = Array.from({ length: rows }, () => Array(cols).fill(false))
  for (const d of defs) {
    d.cells.forEach(([r, c], i) => {
      // Two words crossing should agree on the shared letter. If stored data disagrees, trust the matrix letter
      // (what the other apps show) so the board stays playable instead of refusing to load.
      if (white[r][c] && solution[r][c] !== d.answer[i]) {
        solution[r][c] = letterOf(m?.[r]?.[c]) || solution[r][c]
      } else {
        solution[r][c] = d.answer[i]
      }
      white[r][c] = true
    })
  }
  return { rows, cols, white, solution, defs }
}

/** Shape B: a grid with blocks plus clue lists; words are the runs of 2+ cells. */
function wordDefsFromGrid(parsed, answerParsed) {
  const matrix = parsed.matrix || parsed.grid
  if (!Array.isArray(matrix) || matrix.length === 0 || !Array.isArray(matrix[0])) return null
  const rows = matrix.length
  const cols = Math.max(...matrix.map((r) => (Array.isArray(r) ? r.length : 0)))
  if (!cols) return null
  const white = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => !isBlockChar(matrix[r]?.[c])))
  // Solution: an explicit answer grid when it has the right shape, otherwise the matrix itself.
  const ag = answerParsed && !Array.isArray(answerParsed) && typeof answerParsed === 'object' ? (answerParsed.grid || answerParsed.matrix) : answerParsed
  const agRows = Array.isArray(ag) && ag.length === rows ? ag.map((row) => (typeof row === 'string' ? [...row] : row)) : null
  const useAnswerGrid = !!agRows && agRows.every((row) => Array.isArray(row) && row.length >= cols)
  const solution = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => (white[r][c] ? letterOf(useAnswerGrid ? agRows[r][c] : matrix[r]?.[c]) : '')))
  const across = parsed.acrossClues || parsed.across || parsed.clues?.across || []
  const down = parsed.downClues || parsed.down || parsed.clues?.down || []
  const clueMap = (list) => {
    const byNumber = new Map()
    const ordered = []
    ;(Array.isArray(list) ? list : []).forEach((clue) => {
      if (clue && typeof clue === 'object') {
        const text = String(clue.clue ?? clue.hint ?? '').trim()
        if (clue.number != null) byNumber.set(Number(clue.number), text)
        ordered.push(text)
      } else {
        const m = /^\s*(\d+)\s*[.):-]\s*(.*)$/s.exec(String(clue ?? ''))
        if (m) { byNumber.set(Number(m[1]), m[2].trim()); ordered.push(m[2].trim()) } else ordered.push(String(clue ?? '').trim())
      }
    })
    return { byNumber, ordered }
  }
  const cm = { [ACROSS]: clueMap(across), [DOWN]: clueMap(down) }
  const defs = []
  const w = (r, c) => r >= 0 && c >= 0 && r < rows && c < cols && white[r][c]
  // Same reading-order numbering the old component used, restricted to cells that really start a word of 2+ cells.
  let n = 0
  const seen = { [ACROSS]: 0, [DOWN]: 0 }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!w(r, c)) continue
      const startsAcross = !w(r, c - 1) && w(r, c + 1)
      const startsDown = !w(r - 1, c) && w(r + 1, c)
      if (!startsAcross && !startsDown) continue
      n++
      for (const [dir, starts] of [[ACROSS, startsAcross], [DOWN, startsDown]]) {
        if (!starts) continue
        const cells = []
        let rr = r, cc = c
        while (w(rr, cc)) { cells.push([rr, cc]); if (dir === ACROSS) cc++; else rr++ }
        const idx = seen[dir]++
        const text = cm[dir].byNumber.get(n) ?? cm[dir].ordered[idx] ?? ''
        defs.push({ dir, cells, answer: cells.map(([a, b]) => solution[a][b]).join(''), clue: text, number: n })
      }
    }
  }
  if (!defs.length) return null
  return { rows, cols, white, solution, defs }
}

/**
 * Build the model from already-parsed puzzle fields (question object, answer value).
 * Returns null when the data cannot be played.
 */
export function buildCrossword(question, answer) {
  if (!question || typeof question !== 'object') return null
  const base = wordDefsFromWords(question) || wordDefsFromGrid(question, answer)
  if (!base) return null
  const { rows, cols, white, solution, defs } = base

  // Numbers: reading order over cells where a word starts (shape B already numbered; recompute so both agree).
  const starts = new Set(defs.map((d) => keyOf(d.cells[0][0], d.cells[0][1])))
  const numbers = {}
  let n = 0
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (starts.has(keyOf(r, c))) numbers[keyOf(r, c)] = ++n

  const words = defs.map((d) => {
    const number = numbers[keyOf(d.cells[0][0], d.cells[0][1])]
    return {
      id: `${number}-${d.dir}`, number, dir: d.dir, length: d.cells.length, answer: d.answer,
      clue: d.clue || 'No clue was provided for this word',
      cells: d.cells.map(([r, c]) => ({ r, c })),
    }
  }).sort((a, b) => a.number - b.number || (a.dir === ACROSS ? -1 : 1))

  const byCell = {}
  for (const wd of words) for (const { r, c } of wd.cells) (byCell[keyOf(r, c)] ||= {})[wd.dir] = wd.id
  const byId = Object.fromEntries(words.map((x) => [x.id, x]))
  return { rows, cols, white, solution, numbers, words, byCell, byId, across: words.filter((x) => x.dir === ACROSS), down: words.filter((x) => x.dir === DOWN) }
}

export const isWhite = (model, r, c) => !!model.white[r]?.[c]

/** The word at a cell in `dir`, or null. */
export function wordAt(model, r, c, dir) {
  const id = model.byCell[keyOf(r, c)]?.[dir]
  return id ? model.byId[id] : null
}

/** The word to show for a cell: the wanted direction if a word runs that way, else the other direction. */
export function activeWordFor(model, active, dir) {
  if (!active) return null
  return wordAt(model, active.r, active.c, dir) || wordAt(model, active.r, active.c, dir === ACROSS ? DOWN : ACROSS)
}

export const emptyGrid = (model) => Array.from({ length: model.rows }, () => Array(model.cols).fill(''))

export function wordLetters(word, grid) {
  return word.cells.map(({ r, c }) => grid[r]?.[c] || '')
}
export const isWordFull = (word, grid) => wordLetters(word, grid).every(Boolean)
export function isWordSolved(model, word, grid) {
  return word.cells.every(({ r, c }) => !!grid[r]?.[c] && grid[r][c] === model.solution[r][c])
}

/** First empty cell of a word, or its first cell when the word is full. */
export function firstTargetCell(word, grid) {
  const empty = word.cells.find(({ r, c }) => !grid[r]?.[c])
  return empty || word.cells[0]
}

export function countEmpty(model, grid) {
  let n = 0
  for (let r = 0; r < model.rows; r++) for (let c = 0; c < model.cols; c++) if (model.white[r][c] && !grid[r]?.[c]) n++
  return n
}
export function firstEmptyCell(model, grid) {
  for (let r = 0; r < model.rows; r++) for (let c = 0; c < model.cols; c++) if (model.white[r][c] && !grid[r]?.[c]) return { r, c }
  return null
}
export function isGridCorrect(model, grid) {
  for (let r = 0; r < model.rows; r++) for (let c = 0; c < model.cols; c++) {
    if (model.white[r][c] && grid[r]?.[c] !== model.solution[r][c]) return false
  }
  return true
}
