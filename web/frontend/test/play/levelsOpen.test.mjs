// Difficulty on the puzzle pages: all five levels open to everyone (owner decision 2026-12-21). Before, levels 2-5 showed a
// lock and a coin price, but nothing ever unlocked them ('unlockedLevels' was read and never written), so every web player
// stayed on Easy, which for the image puzzle is always a 2x2 board. Also: the page reopens on the level last chosen per game,
// Expert and Master cut the image puzzle finer (5x5, 6x6), and the image puzzle asks its picture pool before the day's set.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initialLevel, saveLevel, MAX_LEVEL } from '../../src/utils/savedLevel.js'
import { easierFallback } from '../../src/utils/difficultyFallback.js'
import { levelGridSize, scaledTimeLimit, withLevelGrid } from '../../src/components/puzzles/imagepuzzle/levelGrid.js'

const src = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8')
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) } }

test('the selector has no locks, prices or unlock gate; every level calls onSelect', () => {
  const sel = src('components/DifficultySelector.jsx')
  assert.doesNotMatch(sel, /unlockedLevels|isUnlocked|cost|coins|Lock|aria-disabled|cursor-not-allowed/)
  assert.match(sel, /onClick=\{\(\) => onSelect\(level\)\}/)
  for (const f of ['pages/PuzzlePage.jsx', 'components/tutorial/ContextStage.jsx']) {
    assert.doesNotMatch(src(f), /unlockedLevels|onLockedSelect|spendCoins/, f)
  }
})

test('the page opens on the level last chosen for that game (any of the five)', () => {
  const s = store()
  assert.equal(initialLevel(() => s, 'imagepuzzle'), 1)
  saveLevel(() => s, 'imagepuzzle', 5)
  assert.equal(initialLevel(() => s, 'imagepuzzle'), 5)
  assert.equal(initialLevel(() => s, 'trivia'), 1)
  assert.equal(initialLevel(() => store({ rv_level_x: '9' }), 'x'), 1)
  assert.equal(initialLevel(() => store({ rv_level_x: 'abc' }), 'x'), 1)
  assert.equal(initialLevel(() => { throw new Error('blocked') }, 'x'), 1)
  assert.equal(MAX_LEVEL, 5)
  assert.match(src('pages/PuzzlePage.jsx'), /useState\(\(\) => initialLevel\(\(\) => localStorage, type\)\)/)
})

test('image puzzle board per level: stored boards on 1-3, 5x5 on Expert, 6x6 on Master, more time for more pieces', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(levelGridSize), [null, null, null, 5, 6])
  const p = { puzzleId: 'a', question: '{}' }
  assert.equal(withLevelGrid(p, 3), p)
  assert.deepEqual(withLevelGrid(p, 4), { ...p, levelGridSize: 5, hint: undefined })
  assert.equal(withLevelGrid({ ...p, hint: 'Assemble 16 pieces to recreate this' }, 5).hint, 'Assemble 36 pieces to recreate this')
  assert.equal(withLevelGrid(null, 5), null)
  assert.equal(scaledTimeLimit(140000, 4, 5), 219000)
  assert.equal(scaledTimeLimit(140000, 4, 6), 315000)
  assert.equal(scaledTimeLimit(undefined, undefined, 6), 140000)
  const page = src('pages/PuzzlePage.jsx')
  assert.match(page, /if \(type === 'imagepuzzle'\) return withLevelGrid\(next, difficulty\)/)
  const game = src('components/puzzles/ImagePuzzlePuzzle.jsx')
  assert.match(game, /const gridSize = puzzle\.levelGridSize \|\| storedGrid/)
  assert.match(game, /pieces\.every\(\(p, i\) => p === i\)/, 'answer checked on this device, so any cut is valid')
})

test('the image puzzle asks its picture pool before the day set; the legacy endpoint gets the difficulty', () => {
  const page = src('pages/PuzzlePage.jsx')
  const pool = page.indexOf('await nextImagePuzzle(diff)')
  const daily = page.indexOf('for (const d of easierFallback(diff))')
  assert.ok(pool > 0 && daily > pool)
  const api = src('services/api.js')
  assert.match(api, /\/api\/image-puzzles\//)
  assert.match(api, /params\.set\('difficulty', difficulty\)/)
})

test('a level with no puzzles for a game falls back to the nearest easier day set, asked once per visit', () => {
  assert.deepEqual(easierFallback('hard'), ['hard', 'medium', 'easy'])
  assert.deepEqual(easierFallback('medium'), ['medium', 'easy'])
  assert.deepEqual(easierFallback('easy'), ['easy'])
  const page = src('pages/PuzzlePage.jsx')
  assert.match(page, /for \(const d of easierFallback\(diff\)\) \{\s+const found = await dailyPuzzleFor\(type, d\)/)
  assert.match(page, /if \(res\.success\) emptyDaySets\.add\(emptyKey\)/)
  const daily = page.indexOf('easierFallback(diff)'), legacy = page.indexOf('api.fetchNextPuzzle(type, { difficulty: diff })')
  assert.ok(daily > 0 && legacy > daily, 'the legacy endpoint stays the last resort')
})

test('page titles: Antonyms and Synonyms have display names; the unreachable daily streak branch is gone', () => {
  const page = src('pages/PuzzlePage.jsx')
  const names = src('utils/puzzleTitle.js')
  assert.match(names, /antonyms: 'Antonyms'/)
  assert.match(names, /synonyms: 'Synonyms'/)
  assert.doesNotMatch(page, /type === 'daily'/)
  assert.doesNotMatch(page, /incrementStreak/)
})

test('Logic (classic) games take the page level, never a stored row: level n plays tier n-1', async () => {
  const { tierFromPuzzle, isClassicType } = await import('../../src/components/puzzles/classic/common.js')
  const page = src('pages/PuzzlePage.jsx')
  // Returned before any server call: Flow Puzzle has old rows labelled 'easy'/'medium', which map to tiers 1 and 2.
  const local = page.indexOf('if (isClassicType(type)) return { puzzleId: `local-${type}-${Date.now()}`, puzzleType: type, difficulty }')
  assert.ok(local > 0, 'classic games get a local puzzle object')
  assert.ok(local < page.indexOf('easierFallback(diff)') && local < page.indexOf('api.fetchNextPuzzle(type'), 'before the day set and the legacy endpoint')
  for (const t of ['flowpuzzle', 'safesweep', 'tilemerge', 'slidetiles', 'lightflip', 'disctower']) assert.ok(isClassicType(t), t)
  for (let level = 1; level <= MAX_LEVEL; level++) assert.equal(tierFromPuzzle({ difficulty: level }), level - 1)
  assert.equal(tierFromPuzzle({ difficulty: 'easy' }), 1) // why a stored row must not reach these games
})
