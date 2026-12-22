import { parseJsonField } from './puzzleUtils'

// The puzzle payload reaches the web in more than one shape. The generator stores
//   { matrix: [['C','A','T',...], ...], words: [{ word, hint, direction, length }, ...], width, height }
// while older rows are { grid: [[...]], words: ['CAT', ...] } and some use wordList or rows written as strings.
// Anything readable is turned into { grid: string[][], words: string[] }; anything else returns null.

const GRID_KEYS = ['grid', 'matrix', 'board', 'letters', 'rows']
const WORD_KEYS = ['words', 'wordList', 'word_list', 'wordlist']

function toRows(raw) {
  let rows = raw
  if (typeof rows === 'string') rows = rows.split(/\r?\n|,\s*|\s+/).filter(Boolean)
  if (!Array.isArray(rows)) return null
  const out = rows.map((r) => {
    if (typeof r === 'string') return Array.from(r.replace(/\s+/g, '')).map((ch) => ch.toUpperCase())
    if (Array.isArray(r)) return r.map((c) => (c === null || c === undefined ? '' : String(c).toUpperCase()))
    return null
  })
  if (!out.length || out.some((r) => r === null)) return null
  const width = Math.max(...out.map((r) => r.length))
  if (width < 1) return null
  return out.map((r) => (r.length === width ? r : [...r, ...Array(width - r.length).fill('')]))
}

// Some stored boards were never filled in: about 1,600 small (5x5) generator rows keep "_" in every cell no word uses
// (e.g. [["O","R","A","L","_"], ...]). Any cell that is not a single letter ("_", "", "-", "?", digits, padding of a short
// row) gets a filler letter here, so the board reads as a normal word search. The letters come from a generator seeded by
// the stored text: the same puzzle always shows the same board. The stored rows are not changed.
const FILLER = 'ABCDEFGHIJKLMNOPRSTUVWY'
const isLetter = (c) => typeof c === 'string' && /^\p{L}$/u.test(c)

function seededLetters(seedText) {
  let h = 2166136261
  for (let i = 0; i < seedText.length; i++) { h ^= seedText.charCodeAt(i); h = Math.imul(h, 16777619) }
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return FILLER[(((t ^ (t >>> 14)) >>> 0) % FILLER.length)]
  }
}

export function fillPlaceholders(grid, seedText = '') {
  if (grid.every((r) => r.every(isLetter))) return grid
  const next = seededLetters(String(seedText))
  return grid.map((r) => r.map((c) => (isLetter(c) ? c : next())))
}

function toWords(raw) {
  let list = raw
  if (typeof list === 'string') list = list.split(/[,;\n]/)
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const words = []
  for (const item of list) {
    const text = typeof item === 'string' ? item : item && typeof item === 'object' ? (item.word ?? item.text ?? item.answer ?? item.value) : null
    if (typeof text !== 'string') continue
    const w = text.toUpperCase().replace(/[\s\-'.]/g, '')
    if (w && !seen.has(w)) { seen.add(w); words.push(w) }
  }
  return words
}

export function normalizeWordSearch(question) {
  const parsed = parseJsonField(question)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  let grid = null
  for (const k of GRID_KEYS) { grid = toRows(parsed[k]); if (grid) break }
  let words = []
  for (const k of WORD_KEYS) { words = toWords(parsed[k]); if (words.length) break }
  if (!grid || !words.length) return null
  // a grid too small to hold any of the words cannot be played
  words = words.filter((w) => w.length <= Math.max(grid.length, grid[0].length))
  if (!words.length) return null
  return { grid: fillPlaceholders(grid, typeof question === 'string' ? question : JSON.stringify(question ?? '')), words }
}
