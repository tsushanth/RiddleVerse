// Per-browser cache of today's daily puzzles (rv_daily_puzzles). Entries are keyed by type AND difficulty:
// they used to be keyed by type only, so once any difficulty of a game had been loaded today, switching
// difficulty kept serving that first difficulty's puzzles until the next day.

export const DAILY_CACHE_KEY = 'rv_daily_puzzles'

export const dailyCacheKey = (type, difficulty) => `${type}@${difficulty}`

function store(storage) {
  if (storage !== undefined) return storage
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

/** Today's cached puzzles for a type+difficulty, or null (nothing cached, stale day, unreadable). */
export function readDailyCache(type, difficulty, today, storage) {
  try {
    const raw = store(storage)?.getItem(DAILY_CACHE_KEY)
    if (!raw) return null
    const cache = JSON.parse(raw)
    if (cache.date !== today) return null
    // a damaged entry (not a list of puzzle objects) is ignored so the page fetches a fresh set
    const list = cache.puzzles?.[dailyCacheKey(type, difficulty)]
    return Array.isArray(list) && list.every((p) => p && typeof p === 'object') ? list : null
  } catch {
    return null
  }
}

/** Store a server response (`puzzles` is { type: [...] }) for one difficulty, keeping the other entries of the same day. */
export function writeDailyCache(date, puzzles, difficulty, storage) {
  try {
    const s = store(storage)
    if (!s) return
    const keyed = Object.fromEntries(Object.entries(puzzles || {}).map(([t, list]) => [dailyCacheKey(t, difficulty), list]))
    let existing = {}
    try { existing = JSON.parse(s.getItem(DAILY_CACHE_KEY) || '{}') || {} } catch { existing = {} }
    const merged = existing.date === date ? { ...existing.puzzles, ...keyed } : keyed // a new day replaces the whole cache
    s.setItem(DAILY_CACHE_KEY, JSON.stringify({ date, puzzles: merged }))
  } catch { /* quota exceeded: still works via the server */ }
}
