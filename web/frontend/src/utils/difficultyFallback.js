// Difficulties to try for a game's day set: the one asked for, then each easier one. Some games have no puzzles at a level
// (crossword has none at hard), and with every level open (2026-12-21) those pages would otherwise fail to load.
export function easierFallback(diff) {
  const order = ['hard', 'medium', 'easy']
  const i = order.indexOf(diff)
  return i < 0 ? [diff] : order.slice(i)
}
