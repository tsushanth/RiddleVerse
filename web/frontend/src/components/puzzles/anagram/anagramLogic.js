// Pure logic for the Anagram game: the hint ladder, clue sanitising and the scramble. No React, no storage, no network.
// English only (the bank and the clues are English).

const letters = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '')

/** Number of leading letters two words may share before the clue counts as "built on the answer". */
function stemLength(answer) {
  const n = answer.length
  return n <= 5 ? Math.max(3, n - 1) : Math.max(4, Math.ceil(n * 0.6))
}

function commonPrefix(a, b) {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

/** True when one clue word is the answer, contains it, or shares most of its leading letters ("shopping" for SHOP). */
function tokenLeaks(token, answer) {
  const t = token.toLowerCase()
  if (!t) return false
  if (t.includes(answer)) return true
  return commonPrefix(t, answer) >= stemLength(answer)
}

/** Does this clue give the answer away (the word itself, a longer word containing it, or a close relative)? */
export function clueLeaksAnswer(clue, answer) {
  const a = letters(answer)
  if (!a) return false
  const text = String(clue || '').toLowerCase()
  if (text.includes(a)) return true
  if (letters(text).includes(a)) return true // "bo dy" or "a-b-o-d-y"
  return (text.match(/[a-z]+/g) || []).some((tok) => tokenLeaks(tok, a))
}

/**
 * The clue with every leaking word replaced by a blank, or '' when nothing useful is left (more than half the words
 * hidden, or the clue is only the generic "N-letter word" filler the old generator stored).
 */
export function sanitizeClue(clue, answer) {
  const a = letters(answer)
  const raw = String(clue || '').trim()
  if (!raw || !a) return ''
  if (/^\d+[- ]letter word\.?$/i.test(raw)) return ''
  let words = 0
  let hidden = 0
  const masked = raw.replace(/[A-Za-z]+/g, (tok) => {
    words += 1
    if (tokenLeaks(tok, a)) { hidden += 1; return '____' }
    return tok
  })
  if (words === 0 || hidden * 2 > words) return ''
  return clueLeaksAnswer(masked, a) ? '' : masked
}

/**
 * The hint ladder: an array of hint texts, level 1 first. Each level adds to the one before and none ever contains the
 * whole word; every level hides at least two letters.
 *   1  the clue (or the length when there is no safe clue)
 *   2  the first letter
 *   3  the first and the last letter                     (words of 4+ letters)
 *   4  first, last and the middle letter in place        (words of 6+ letters), e.g. "P _ _ T _ _ N"
 * A rung whose fixed wording would itself contain the answer (an answer such as "starts") is left out.
 */
export function hintLadder(answer, clue) {
  const a = letters(answer).toUpperCase()
  const n = a.length
  if (n === 0) return []
  const safe = sanitizeClue(clue, a)
  const rungs = [safe ? `Clue: ${safe}` : `It has ${n} letters.`]
  if (n >= 3) {
    rungs.push(`It starts with ${a[0]}.`)
    if (n >= 4) rungs.push(`It starts with ${a[0]} and ends with ${a[n - 1]}.`)
    if (n >= 6) {
      const mid = Math.floor(n / 2)
      rungs.push(a.split('').map((ch, i) => (i === 0 || i === n - 1 || i === mid ? ch : '_')).join(' '))
    }
  }
  return rungs.filter((t) => !t.toLowerCase().includes(a.toLowerCase()))
}

/** Hint texts a player has opened after pressing the hint button `level` times (0 = none). */
export function hintsShown(answer, clue, level) {
  return hintLadder(answer, clue).slice(0, Math.max(0, level))
}

/**
 * Scramble a word: never the word itself, never with its first letters still in place (short words: not even the first
 * letter), and with at most a third of the letters left where they were. `rng` returns a number in [0, 1).
 */
export function scrambleWord(word, rng = Math.random) {
  const w = letters(word)
  const n = w.length
  if (n < 2 || new Set(w).size < 2) return w.toUpperCase()
  const maxFixed = Math.max(1, Math.floor(n / 3))
  const maxPrefix = n <= 5 ? 0 : n <= 7 ? 1 : 2
  const shuffled = () => {
    const a = w.split('')
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a.join('')
  }
  const ok = (s) => {
    if (s === w) return false
    let fixed = 0
    for (let i = 0; i < n; i++) if (s[i] === w[i]) fixed++
    return fixed <= maxFixed && commonPrefix(s, w) <= maxPrefix
  }
  for (let i = 0; i < 200; i++) {
    const s = shuffled()
    if (ok(s)) return s.toUpperCase()
  }
  // Fallback that always differs: rotate until the arrangement is not the word.
  for (let r = 1; r < n; r++) {
    const s = w.slice(r) + w.slice(0, r)
    if (s !== w) return s.toUpperCase()
  }
  return w.toUpperCase()
}
