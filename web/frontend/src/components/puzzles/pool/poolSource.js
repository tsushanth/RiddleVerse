// Next puzzle for the games that used to cycle a small day set (3, 5 or 10 puzzles; some medium sets were copies of one
// puzzle): the pool size from the server (backend /api/puzzle-pool, one entry per distinct puzzle), the next index from this
// device's shuffle bag, then that puzzle. Every distinct puzzle comes once before any repeats. Null when the pool has none
// or cannot be read (the page then uses the day set). Same list as the backend's services/puzzlePool.js POOL_TYPES.
import { nextBagIndex } from '../imagepuzzle/imagePuzzleBag.js'

export const POOL_TYPES = new Set([
  'letterset', 'uniqueobject', 'memorystory', 'wordsnake', 'memoryretention', 'wordsearch', 'memorypreviouspair', 'math',
  'wordprefix', 'antonyms', 'trivia', 'synonyms', 'memorysequencing', 'memoryprevioussingle', 'realorai', 'crossword',
  'sentencetransitions', 'conversion',
])

export const poolBagKey = (type, difficulty) => `rv_poolbag_${type}_${difficulty}`

// Loaded on first use so this module stays testable without the browser API client.
const defaultFetchPool = async (type, difficulty, index) => (await import('../../../services/api')).api.fetchPuzzlePool(type, difficulty, index)

const counts = new Map()

export async function nextPoolPuzzle(type, difficulty, { storage = window.localStorage, fetchPool = defaultFetchPool } = {}) {
  const key = `${type}:${difficulty}`
  let count = counts.get(key)
  if (!Number.isInteger(count)) {
    const info = await fetchPool(type, difficulty)
    count = info?.success ? info.count : 0
    counts.set(key, count) // 0 is remembered too: a level with no puzzles is asked once per visit
  }
  const index = nextBagIndex(storage, poolBagKey(type, difficulty), count)
  if (index === null) return null
  const res = await fetchPool(type, difficulty, index)
  if (res?.success && res.puzzleData) {
    if (Number.isInteger(res.count) && res.count !== count) counts.set(key, res.count) // the pool changed: next bag follows
    return res.puzzleData
  }
  return null
}
