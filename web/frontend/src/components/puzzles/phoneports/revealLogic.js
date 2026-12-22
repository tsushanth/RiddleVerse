// Progressive Reveal ("Guess the blurred image"), as the Android app plays it (ProgressiveRevealPuzzleScreen.kt +
// AnswerMatcher.kt). Rows come from the server (type 'progressiverevelation'): four clues from hardest to easiest, a stored
// picture (Supabase storage) with a blur per step, a 5-minute limit and points per step (100, 80, 60, 40). A wrong guess moves
// on to the next clue and a sharper picture; after the last clue the answer is shown.
import { parseJsonField } from '../puzzleUtils.js'
import { levelOf } from './levels.js'

/** The row the phone parses, or null when it has no answer or no clues. */
export function parseRevealRow(puzzle) {
  const q = parseJsonField(puzzle?.question)
  const a = parseJsonField(puzzle?.answer)
  if (!q || typeof q !== 'object') return null
  const correctAnswer = typeof a === 'object' && a ? String(a.correctAnswer || '').trim() : ''
  const clues = (Array.isArray(q.clues) ? q.clues : [])
    .map((c, i) => ({ level: Number(c?.level) || i + 1, difficulty: String(c?.difficulty || 'medium'), text: String(c?.text || ''), hint: c?.hint ? String(c.hint) : '' }))
    .filter((c) => c.text)
  if (!correctAnswer || !clues.length) return null
  const image = q.image && typeof q.image === 'object' ? q.image : {}
  const blurLevels = Array.isArray(image.blurLevels) ? image.blurLevels.map((b, i) => ({ step: Number(b?.step) || i + 1, blur: Number(b?.blur) || 0, description: String(b?.description || '') })) : []
  const flow = q.gameFlow && typeof q.gameFlow === 'object' ? q.gameFlow : {}
  return {
    correctAnswer,
    clues,
    category: String(q.category || 'general').replace(/_+/g, ' ').trim(), // stored as famous_people; shown as words
    imageUrl: typeof image.url === 'string' && /^https:\/\//.test(image.url) ? image.url : '',
    blurLevels,
    totalSteps: Number(flow.totalSteps) || 5,
    scoring: flow.scoringSystem && typeof flow.scoringSystem === 'object' ? flow.scoringSystem : {},
    timeLimitSec: Math.round((Number(q.timeLimit) || 300000) / 1000),
    instructions: String(q.instructions || "Guess what's in the image!"),
  }
}

/** The blur (px) for a step; 0 once the game is over (the phone shows the clear picture). */
export function blurAt(row, step) {
  const b = row.blurLevels.find((l) => l.step === step)
  return b ? b.blur : 0
}

// ---- AnswerMatcher.kt ----------------------------------------------------------------------------------------------
const SYNONYMS = {
  car: ['automobile', 'vehicle', 'auto'], dog: ['canine', 'puppy', 'hound', 'mutt'], cat: ['feline', 'kitten', 'kitty'],
  house: ['home', 'building', 'residence'], phone: ['telephone', 'mobile', 'cell', 'smartphone'],
  computer: ['pc', 'laptop', 'desktop', 'machine'], bike: ['bicycle', 'cycle'], plane: ['airplane', 'aircraft', 'jet'],
  boat: ['ship', 'vessel', 'yacht'], tree: ['oak', 'pine', 'maple', 'birch', 'cedar'], flower: ['rose', 'daisy', 'tulip', 'lily'],
  bird: ['eagle', 'robin', 'sparrow', 'hawk'], fish: ['salmon', 'trout', 'bass', 'tuna'], food: ['meal', 'dish', 'cuisine'],
  drink: ['beverage', 'liquid', 'fluid'], book: ['novel', 'tome', 'publication'], movie: ['film', 'cinema', 'picture'],
  music: ['song', 'tune', 'melody'], picture: ['photo', 'image', 'photograph'],
}
const IGNORED = new Set(('a an the is are was were be been being have has had do does did will would could should may might can must shall ' +
  'this that these those in on at by for with without of to from up down out off over under again further then once here there when ' +
  'where why how all any both each few more most other some such no nor not only own same so than too very just now').split(' '))
const PLURALS = [[/ies$/, 'y'], [/ves$/, 'f'], [/ches$/, 'ch'], [/shes$/, 'sh'], [/xes$/, 'x'], [/oes$/, 'o'], [/s$/, '']]

export const normalizeAnswer = (t) => String(t || '').normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
const keyWords = (t) => [...new Set(t.split(' ').filter((w) => w.length > 2 && !IGNORED.has(w)))]

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return dp[a.length][b.length]
}
const similarity = (a, b) => { const m = Math.max(a.length, b.length); return m === 0 ? 1 : 1 - levenshtein(a, b) / m }
const singular = (t) => t.split(' ').map((w) => { for (const [re, to] of PLURALS) if (re.test(w)) return w.replace(re, to); return w }).join(' ')

/** AnswerMatcher.isMatch: exact, synonym, partial (80% of key words), fuzzy (similarity 0.7), plural. */
export function matchAnswer(user, correct, { partial = true, synonyms = true, typos = true } = {}) {
  const u = normalizeAnswer(user)
  const c = normalizeAnswer(correct)
  const none = (confidence = 0) => ({ isMatch: false, confidence, type: 'none' })
  if (!u || !c) return none()
  if (u === c) return { isMatch: true, confidence: 1, type: 'exact' }
  const uw = keyWords(u)
  const cw = keyWords(c)
  if (synonyms) {
    for (const x of cw) for (const y of uw) {
      if ((SYNONYMS[x] || []).includes(y) || (SYNONYMS[y] || []).includes(x)) return { isMatch: true, confidence: 0.9, type: 'synonym' }
    }
  }
  if (partial && cw.length) {
    let hits = 0
    for (const x of cw) if (uw.some((y) => y.includes(x) || x.includes(y))) hits++
    const conf = hits / cw.length
    if (conf >= 0.8) return { isMatch: true, confidence: conf, type: 'partial' }
  }
  if (typos) {
    const s = similarity(u, c)
    if (s >= 0.7) return { isMatch: true, confidence: s, type: 'fuzzy' }
    let w = 0
    for (const x of cw) for (const y of uw) w = Math.max(w, similarity(y, x))
    if (w >= 0.7) return { isMatch: true, confidence: w, type: 'fuzzy' }
  }
  if (singular(u) === singular(c)) return { isMatch: true, confidence: 0.95, type: 'plural' }
  // The phone returns confidence 0 for every miss, so its "how close" messages always read the last one.
  return none()
}

// The phone's strictness follows the row's difficulty; the site level picks it: Easy 'easy' (typos accepted from the first
// clue), Medium 'medium', Hard 'hard' (typos from clue 3), Expert and Master 'hardest' (no partial answers either).
const STRICT = { 1: 'easy', 2: 'medium', 3: 'hard', 4: 'hardest', 5: 'hardest' }

/** checkProgressiveAnswer for the site level at a step. */
export function checkReveal(user, correct, level, step) {
  const d = STRICT[levelOf(level)]
  return matchAnswer(user, correct, { partial: d !== 'hardest', synonyms: true, typos: step > 2 || d === 'easy' })
}

const TYPE_FACTOR = { exact: 1, synonym: 0.95, partial: 0.9, plural: 0.98, fuzzy: 0.85, none: 0 }

/** Points for a right guess at a step: the row's correctAtStepN (default 20) x match type x confidence. */
export function revealScore(row, step, match) {
  const base = Number(row.scoring[`correctAtStep${step}`]) || 20
  return Math.trunc(base * TYPE_FACTOR[match.type] * match.confidence)
}

/** The phone's message after a wrong guess, from how close it was. */
export function wrongMessage(confidence) {
  if (confidence > 0.65) return 'So close! Check your spelling or try a different form of the word.'
  if (confidence > 0.45) return "You're getting warmer! Think about similar or related words."
  if (confidence > 0.25) return "Not quite right, but you're thinking in the right direction."
  return 'Not the right answer. Try the next clue for more help!'
}
