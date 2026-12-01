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
  return { grid, words }
}
