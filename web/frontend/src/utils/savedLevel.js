// The difficulty a puzzle page opens on: the level last chosen for that game on this device. All five levels are open to
// everyone (owner decision 2026-12-21: no locks, no coin prices).

export const MAX_LEVEL = 5

const key = (type) => `rv_level_${type}`

export function initialLevel(getStorage, type) {
  try {
    const saved = parseInt(getStorage().getItem(key(type)) || '1', 10)
    return Number.isInteger(saved) && saved >= 1 && saved <= MAX_LEVEL ? saved : 1
  } catch {
    return 1
  }
}

export function saveLevel(getStorage, type, level) {
  try { getStorage().setItem(key(type), String(level)) } catch { /* private mode: not remembered */ }
}
