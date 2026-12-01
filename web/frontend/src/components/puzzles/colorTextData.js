import { parseJsonField } from './puzzleUtils'

// Colour Match (Stroop): "what COLOUR is this word printed in?". Android makes the rounds on the device from a config row
// {"difficulty","totalQuestions","gameType":"colorTextMatching"} (LocalPuzzleGenerator.kt), the backend has no generator and
// stores no rows, so the web gets either that config or the page's empty fallback puzzle. A puzzle with ready `items`
// (or a single question with options) is used as it comes; anything else gets its rounds built here, the same way for the
// same puzzle id.
export const COLOR_NAMES = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan']
const TOTAL_BY_LEVEL = { easy: 10, medium: 15, hard: 20 }

function seedFrom(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
function rng(seed) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
function mmss(sec) { return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` }

export function generateColorRounds(total, seedText, colorCount = 6) {
  const rand = rng(seedFrom(`colortext:${seedText}`))
  const palette = COLOR_NAMES.slice(0, Math.max(4, Math.min(colorCount, COLOR_NAMES.length)))
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  const items = []
  for (let i = 0; i < total; i++) {
    const displayColor = pick(palette)
    const congruent = rand() < 0.2 // mostly a word that names a different colour: that is the point of the game
    const text = congruent ? displayColor : pick(palette.filter((c) => c !== displayColor))
    const others = palette.filter((c) => c !== displayColor)
    const options = [displayColor]
    while (options.length < 4) { const c = others.splice(Math.floor(rand() * others.length), 1)[0]; options.push(c) }
    for (let k = options.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [options[k], options[j]] = [options[j], options[k]] }
    items.push({ text: text.toUpperCase(), displayColor, options })
  }
  return { items, answers: items.map((it) => it.displayColor) }
}

/** { mode: 'multi', items, answers, timer } or { mode: 'single' } (the original one-question form). */
export function normalizeColorText(puzzle) {
  const parsed = parseJsonField(puzzle?.question)
  const answerParsed = parseJsonField(puzzle?.answer)
  const listed = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : []
  const items = listed.filter((it) => it && (typeof it === 'object' || typeof it === 'string'))
  if (items.length) {
    const answers = Array.isArray(answerParsed?.answers) ? answerParsed.answers : Array.isArray(answerParsed) ? answerParsed : items.map((it) => it?.displayColor || '')
    return { mode: 'multi', items, answers: answers.map(String), timer: puzzle?.timer || mmss(items.length * 6) }
  }
  const options = Array.isArray(puzzle?.options) ? puzzle.options.filter((o) => typeof o === 'string' && o) : []
  const single = typeof puzzle?.question === 'string' && puzzle.question.trim() && !(parsed && typeof parsed === 'object') && options.length >= 2 && typeof puzzle?.answer === 'string' && puzzle.answer.trim()
  if (single) return { mode: 'single', options }
  const level = String(parsed?.difficulty ?? puzzle?.difficulty ?? 'easy').toLowerCase()
  const asked = Number(parsed?.totalQuestions)
  const total = Number.isFinite(asked) && asked > 0 ? Math.max(5, Math.min(20, Math.round(asked))) : TOTAL_BY_LEVEL[level] || 10
  const made = generateColorRounds(total, puzzle?.puzzleId ?? level, level === 'hard' ? 8 : level === 'medium' ? 6 : 5)
  return { mode: 'multi', items: made.items, answers: made.answers, timer: puzzle?.timer || mmss(total * 6) }
}
