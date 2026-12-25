// "Leaderboard name" input rules, the same as the server's (web/backend/services/leaderboardNames.js): 2..20 characters,
// letters (any script), digits, spaces and . _ ' -, starting with a letter or digit. The field drops anything else as it is
// typed, so the player never needs an error message. Pure, so node:test can check it.
export const NAME_MAX = 20

/** What the field keeps from a keystroke or paste: allowed characters only, at most NAME_MAX of them, no leading space/symbol. */
export function cleanNameInput(value) {
  if (typeof value !== 'string') return ''
  const kept = value.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '')
  return [...kept].slice(0, NAME_MAX).join('')
}

/** Ready to send: empty (clears the choice) or 2..20 characters after trimming. */
export function savableName(value) {
  const t = cleanNameInput(value).trim()
  const n = [...t].length
  return n === 0 || (n >= 2 && n <= NAME_MAX) ? t : null
}
