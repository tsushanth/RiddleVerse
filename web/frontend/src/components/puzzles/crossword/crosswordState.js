// Crossword play state as a pure reducer: selection, direction, typing and hints.
// The component only renders this state and forwards events, so every rule below is unit tested without a DOM.
import {
  ACROSS, DOWN, cellKey, emptyGrid, isWhite, wordAt, activeWordFor, firstTargetCell, isWordSolved,
} from './crosswordModel.js'

// Hint costs, in puzzle points (same scale as the other web word games: WordHive -10, Grid -15, Code Cracker -20).
export const HINT_COST_PER_LETTER = 5
export const BASE_SCORE = 100
export const MIN_SCORE = 10
// How long the active word may sit untouched before the Hint button is offered as the next step.
export const STUCK_MS = 20000

export function initState(model, { selectFirst = true } = {}) {
  const state = { grid: emptyGrid(model), revealed: {}, active: null, direction: ACROSS }
  if (selectFirst && model.words.length) return selectWord(model, state, model.words[0])
  return state
}

export const revealedCount = (state) => Object.keys(state.revealed).length
export const hintCost = (state) => revealedCount(state) * HINT_COST_PER_LETTER
export const score = (state) => Math.max(MIN_SCORE, BASE_SCORE - hintCost(state))
export const isLocked = (state, r, c) => !!state.revealed[cellKey(r, c)]

export function currentWord(model, state) {
  return activeWordFor(model, state.active, state.direction)
}

/** Select a word: all its cells highlight, the cursor goes to the first empty cell (or the first cell if full). */
export function selectWord(model, state, word) {
  if (!word) return state
  const cell = firstTargetCell(word, state.grid)
  return { ...state, active: { r: cell.r, c: cell.c }, direction: word.dir }
}

function setActive(model, state, r, c, preferred) {
  const dir = wordAt(model, r, c, preferred) ? preferred : (preferred === ACROSS ? DOWN : ACROSS)
  return { ...state, active: { r, c }, direction: wordAt(model, r, c, dir) ? dir : preferred }
}

function otherDir(d) { return d === ACROSS ? DOWN : ACROSS }

// Next/previous white cell in a line, skipping block squares (the arrow-key behaviour the game always had).
function stepInLine(model, r, c, dir, sign) {
  const dr = dir === DOWN ? sign : 0
  const dc = dir === ACROSS ? sign : 0
  let nr = r + dr, nc = c + dc
  while (nr >= 0 && nc >= 0 && nr < model.rows && nc < model.cols) {
    if (isWhite(model, nr, nc)) return { r: nr, c: nc }
    nr += dr
    nc += dc
  }
  return null
}

// Next cell of the active word after (r,c) that is not locked by a hint; null at the end of the word.
function nextInWord(model, state, r, c) {
  const word = activeWordFor(model, { r, c }, state.direction)
  if (!word) return null
  const i = word.cells.findIndex((x) => x.r === r && x.c === c)
  for (let k = i + 1; k < word.cells.length; k++) {
    const cell = word.cells[k]
    if (!isLocked(state, cell.r, cell.c)) return cell
  }
  return null
}

/**
 * Actions:
 *  SELECT_WORD {wordId}            clue row clicked
 *  CLICK_CELL {r,c,wasActive}      grid square clicked (wasActive: it was already the selected square before the press)
 *  FOCUS_CELL {r,c}                square focused by keyboard Tab (never toggles)
 *  SET_DIRECTION {dir}             Across/Down toggle
 *  TYPE {r,c,letter}               letter typed ('' clears)
 *  BACKSPACE_EMPTY {r,c}           Backspace pressed in an empty square
 *  ARROW {r,c,dir,sign}            arrow key
 *  HINT_LETTER / HINT_WORD         reveal the selected square / the active word
 */
export function reduce(model, state, action) {
  switch (action.type) {
    case 'SELECT_WORD': {
      const word = model.byId[action.wordId]
      return selectWord(model, state, word)
    }
    case 'CLICK_CELL': {
      const { r, c } = action
      if (!isWhite(model, r, c)) return state
      const hasA = !!wordAt(model, r, c, ACROSS)
      const hasD = !!wordAt(model, r, c, DOWN)
      if (action.wasActive && hasA && hasD) return { ...state, active: { r, c }, direction: otherDir(state.direction) }
      return setActive(model, state, r, c, state.direction)
    }
    case 'FOCUS_CELL': {
      const { r, c } = action
      if (!isWhite(model, r, c)) return state
      if (state.active && state.active.r === r && state.active.c === c) return state
      return setActive(model, state, r, c, state.direction)
    }
    case 'SET_DIRECTION': {
      const dir = action.dir
      const word = state.active ? wordAt(model, state.active.r, state.active.c, dir) : null
      if (word) return { ...state, direction: dir }
      // Nothing runs that way through the selected square: jump to the first word that does, so the press always does something.
      const first = (dir === ACROSS ? model.across : model.down)[0]
      return first ? selectWord(model, state, first) : state
    }
    case 'TYPE': {
      const { r, c } = action
      if (!isWhite(model, r, c)) return state
      const letter = action.letter
      if (isLocked(state, r, c)) {
        // A hint letter is final: typing over it just moves on.
        const nxt = letter ? nextInWord(model, state, r, c) : null
        return nxt ? { ...state, active: { r: nxt.r, c: nxt.c } } : state
      }
      const grid = state.grid.map((row) => [...row])
      grid[r][c] = letter
      const next = { ...state, grid, active: { r, c } }
      if (!letter) return next
      const nxt = nextInWord(model, next, r, c)
      return nxt ? { ...next, active: { r: nxt.r, c: nxt.c } } : next
    }
    case 'BACKSPACE_EMPTY': {
      const p = stepInLine(model, action.r, action.c, state.direction, -1)
      return p ? setActive(model, state, p.r, p.c, state.direction) : state
    }
    case 'ARROW': {
      const p = stepInLine(model, action.r, action.c, action.dir, action.sign)
      const dir = action.dir
      if (!p) return { ...state, direction: wordAt(model, action.r, action.c, dir) ? dir : state.direction }
      return setActive(model, state, p.r, p.c, dir)
    }
    case 'HINT_LETTER': {
      const info = hintInfo(model, state)
      if (!info.letter.enabled) return state
      const { r, c } = state.active
      const grid = state.grid.map((row) => [...row])
      grid[r][c] = model.solution[r][c]
      const next = { ...state, grid, revealed: { ...state.revealed, [cellKey(r, c)]: true } }
      const nxt = nextInWord(model, next, r, c)
      return nxt ? { ...next, active: { r: nxt.r, c: nxt.c } } : next
    }
    case 'HINT_WORD': {
      const info = hintInfo(model, state)
      if (!info.word.enabled) return state
      const word = info.activeWord
      const grid = state.grid.map((row) => [...row])
      const revealed = { ...state.revealed }
      for (const { r, c } of word.cells) {
        if (revealed[cellKey(r, c)] || !model.solution[r][c]) continue
        grid[r][c] = model.solution[r][c]
        revealed[cellKey(r, c)] = true
      }
      return { ...state, grid, revealed }
    }
    default:
      return state
  }
}

/** What each Hint button would do right now, with its cost and the reason when it is off. */
export function hintInfo(model, state) {
  const activeWord = currentWord(model, state)
  const off = (reason) => ({ enabled: false, cost: 0, reason })
  let letter = off('Select a square first.')
  if (state.active) {
    const { r, c } = state.active
    if (isLocked(state, r, c)) letter = off('This letter is already revealed.')
    else if (!model.solution[r][c]) letter = off('No answer is stored for this square.')
    else letter = { enabled: true, cost: HINT_COST_PER_LETTER, reason: '' }
  }
  let word = off('Select a clue first.')
  if (activeWord) {
    const fresh = activeWord.cells.filter(({ r, c }) => !isLocked(state, r, c) && model.solution[r][c]).length
    word = fresh === 0 ? off('Every letter of this word is already revealed.') : { enabled: true, cost: fresh * HINT_COST_PER_LETTER, reason: '' }
  }
  return { activeWord, letter, word }
}

export { isWordSolved }
