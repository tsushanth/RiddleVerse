import { markHintShown, shouldAutoOpenTutorial, shouldPulseHint } from '../../utils/tutorialSeen.js'

// Which puzzle type has which tutorial, and when a tutorial may open by itself.
// Kept free of the (large) tutorial data so the signed-in app can decide whether to show the control without loading it;
// test/play/tutorialSurfaces.test.mjs keeps TUTORIAL_SLUGS equal to the keys of TUTORIALS.

/** Slugs that have an entry in tutorialData.js. */
export const TUTORIAL_SLUGS = [
  'sudoku', 'binarygrid', 'cagemath', 'signgrid', 'tilemerge', 'slidetiles', 'lightflip', 'safesweep', 'disctower',
  'pixellogic', 'tubetint', 'piecepack', 'crateshift', 'conduit', 'wordguess', 'wordladder', 'letterballoons',
  'wordhive', 'codecracker', 'riddles', 'linkup', 'trail', 'crowns', 'flowpuzzle',
  // Quiz-style games of the signed-in app; the slug is the PuzzleRenderer key, so aliases (math, synonym, ...) find them.
  'trivia', 'mathexpression', 'numbersequence', 'anagram', 'synonymgrouping', 'realorai', 'memorysquares', 'memoryprevioussingle',
  'percentage', 'division', 'subtraction', 'contextswitch',
  'mathcrossword', 'connotationwords', 'geographycities', 'geographycountries', // phone ports (mathgeo)
  'memorypreviouspair', 'imagevortex', 'symbolswipe', 'pinballdeflector', 'colormatching', 'musicidentification', // phoneMemoryTutorials.js
  'colorshapematching', // Pair Match, phoneMemoryTutorials.js
]
const HAS = new Set(TUTORIAL_SLUGS)

/**
 * Slugs whose play has a countdown or a timed phase (memorise, then it hides). A tutorial opened over these loses the
 * player time or the memorised items, so it never opens by itself there: the button pulses once instead.
 */
export const TIMED_SLUGS = new Set([
  'trivia', 'mathexpression', 'numbersequence', 'anagram', 'synonymgrouping', 'realorai', 'memorysquares', 'memoryprevioussingle',
  'percentage', 'division', 'subtraction', 'contextswitch',
  'mathcrossword', 'connotationwords', 'geographycities', 'geographycountries', // phone ports (mathgeo)
  'memorypreviouspair', 'imagevortex', 'symbolswipe', 'pinballdeflector', 'colormatching', 'musicidentification',
  'colorshapematching', // Pair Match has a countdown
])

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z]/g, '')

/**
 * The tutorial slug for a puzzle `type` as the apps use it, or null. Handles case and separators (binaryGrid,
 * which_is_real) and the PuzzleRenderer aliases (`typeMap`: alias -> renderer key), so a type that shares a renderer with a
 * tutorial game gets that tutorial.
 */
export function tutorialSlugFor(type, typeMap = {}, has = HAS) {
  if (type == null || type === '') return null
  const raw = String(type)
  const lc = norm(raw)
  for (const c of [lc, typeMap[raw], typeMap[lc]]) {
    if (c && has.has(norm(c))) return norm(c)
  }
  return null
}

/** 'auto' = open by itself on the first visit; 'hint' = pulse the button once instead (never during a timed puzzle). */
export function autoOpenPolicy({ surface, slug, timed = TIMED_SLUGS }) {
  if (surface === 'daily') return 'hint' // the Daily is a timed solve: time starts on load and is shared
  if (timed.has(slug)) return 'hint'
  return 'auto'
}

/**
 * What a surface does when it first shows a game: { open, pulse }. Reads the shared seen state and, for a hint, records
 * that the hint was shown (once per game). Never opens during a timed puzzle: those only pulse the button, once.
 */
export function firstVisitPlan({ surface, slug, nav, storage, timed = TIMED_SLUGS }) {
  if (!slug) return { open: false, pulse: false }
  if (autoOpenPolicy({ surface, slug, timed }) === 'auto') {
    return { open: shouldAutoOpenTutorial(slug, nav, storage), pulse: false }
  }
  const pulse = shouldPulseHint(slug, nav, storage)
  if (pulse) markHintShown(slug, storage)
  return { open: false, pulse }
}
