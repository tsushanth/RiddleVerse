// Remembers, per game, that the guided tutorial was shown so it opens by itself only once.
const key = (slug) => `rv_tutorial_seen_${slug}`

/** True when the tutorial was already shown, or when storage is unavailable (never nag if we cannot remember). */
export function hasSeenTutorial(slug, storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!s) return true
    return s.getItem(key(slug)) === '1'
  } catch {
    return true
  }
}

export function markTutorialSeen(slug, storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (s) s.setItem(key(slug), '1')
  } catch { /* ignore */ }
}

/** Open by itself only for a real first visit: not for automated browsers (crawlers, previews, tests). */
export function shouldAutoOpenTutorial(slug, nav, storage) {
  const n = nav || (typeof navigator !== 'undefined' ? navigator : {})
  if (n.webdriver) return false
  return !hasSeenTutorial(slug, storage)
}
