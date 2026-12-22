// About 1,600 stored word search boards (small 5x5 generator rows) were never filled in: every cell no word uses is "_".
// The normaliser fills such cells with letters, the same letters every time for the same puzzle, and leaves the words alone.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, WSData
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  WSData = await server.ssrLoadModule('/src/components/puzzles/wordSearchData.js')
})
after(async () => { await server?.close() })

// a stored row as it is in Supabase (puzzle 213022e7..., abridged hints)
const STORED = JSON.stringify({
  matrix: [['O', 'R', 'A', 'L', '_'], ['T', 'O', 'N', 'E', '_'], ['E', '_', 'A', 'A', '_'], ['A', 'S', 'I', 'N', '_'], ['R', 'O', 'L', 'E', '_']],
  words: [
    { word: 'ORAL', startX: 0, startY: 0, direction: 'horizontal', length: 4 },
    { word: 'LEAN', startX: 3, startY: 0, direction: 'vertical', length: 4 },
    { word: 'TONE', startX: 0, startY: 1, direction: 'horizontal', length: 4 },
    { word: 'ROLE', startX: 0, startY: 4, direction: 'horizontal', length: 4 },
  ],
  width: 5, height: 5,
})

test('placeholder cells become letters; placed letters stay; same puzzle, same board', () => {
  const a = WSData.normalizeWordSearch(STORED)
  assert.equal(a.grid.length, 5)
  for (const row of a.grid) for (const c of row) assert.match(c, /^\p{L}$/u, `cell ${JSON.stringify(c)}`)
  assert.deepEqual(a.grid[0].slice(0, 4), ['O', 'R', 'A', 'L'])
  assert.deepEqual(a.grid[4].slice(0, 4), ['R', 'O', 'L', 'E'])
  assert.deepEqual(a.grid.map((r) => r[3]).slice(0, 4), ['L', 'E', 'A', 'N'])
  assert.deepEqual(WSData.normalizeWordSearch(STORED).grid, a.grid, 'stable across renders')
  assert.deepEqual(a.words, ['ORAL', 'LEAN', 'TONE', 'ROLE'])
})

test('other placeholders and short rows are filled; a full board is returned as is', () => {
  const g = WSData.fillPlaceholders([['A', '', '-'], ['?', '1', ' ']], 'seed')
  for (const row of g) for (const c of row) assert.match(c, /^\p{L}$/u)
  assert.equal(g[0][0], 'A')
  const full = [['Ñ', 'B'], ['C', 'D']]
  assert.equal(WSData.fillPlaceholders(full, 'x'), full, 'letters, accented ones too, are kept')
  const ragged = WSData.normalizeWordSearch(JSON.stringify({ grid: ['CAT', 'DO'], words: ['CAT'] }))
  assert.equal(ragged.grid[1].length, 3)
  assert.match(ragged.grid[1][2], /^\p{L}$/u)
})
