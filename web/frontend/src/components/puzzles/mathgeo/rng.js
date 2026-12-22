// Small seedable random source for the phone-game ports (Math Crossword, Word Connotations, Geography), so tests can
// replay a generator. Defaults to Math.random.

export function seeded(seed) {
  let a = seed >>> 0
  return function mulberry32() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Integer in [lo, hi] inclusive (Kotlin Random.nextInt(lo, hi + 1)). */
export const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1))

export const pick = (rng, list) => list[Math.floor(rng() * list.length)]

export function shuffled(rng, list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Web difficulty (1..5, Easy..Master, stored as a number on client-built puzzles) to a tier 0..4.
 * Server strings (easy/medium/hard) map onto the same scale.
 */
export function tierOf(difficulty) {
  if (typeof difficulty === 'number' && Number.isFinite(difficulty)) return Math.min(4, Math.max(0, Math.round(difficulty) - 1))
  const s = String(difficulty ?? '').trim().toLowerCase()
  if (/^\d+$/.test(s)) return Math.min(4, Math.max(0, parseInt(s, 10) - 1))
  return { easy: 0, medium: 1, hard: 2, expert: 3, master: 4 }[s] ?? 0
}
