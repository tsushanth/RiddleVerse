// Next image puzzle for the puzzle page: pool size from the server (cached for the visit), the next index from this device's
// shuffle bag, then that puzzle. Returns null (the page falls back to the day's set) when the pool cannot be read.
import { nextPoolIndex } from './imagePuzzleBag.js'

// Loaded on first use so this module stays testable without the browser API client.
const defaultFetchPool = async (difficulty, index) => (await import('../../../services/api')).api.fetchImagePuzzle(difficulty, index)

const counts = new Map()

export async function nextImagePuzzle(difficulty, { storage = window.localStorage, fetchPool = defaultFetchPool } = {}) {
  let count = counts.get(difficulty)
  if (!Number.isInteger(count)) {
    const info = await fetchPool(difficulty)
    count = info?.success ? info.count : 0
    if (count > 0) counts.set(difficulty, count)
  }
  const index = nextPoolIndex(storage, difficulty, count)
  if (index === null) return null
  const res = await fetchPool(difficulty, index)
  if (res?.success && res.puzzleData) {
    if (Number.isInteger(res.count) && res.count !== count) counts.set(difficulty, res.count) // the pool changed: next bag follows
    return res.puzzleData
  }
  return null
}
