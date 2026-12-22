// Color Shape Match (type key `colormatching`), ported from android/.../AdaptiveColorShapeMatchingPuzzleScreen.kt.
// Rules: a coloured shape and a colour word are shown. Does the WORD name the shape's colour? The word's own ink colour does
// not matter. Answer YES or NO. A wrong answer costs a life; answer every challenge before time and lives run out to win.
import { PHONE_LEVELS, levelOf } from './phoneLevels.js'

/** The phone's colours (Compose Color.Red, Blue, Green, Yellow, Magenta, RvSun, pink, brown) and names. */
export const CM_COLORS = [
  { name: 'RED', hex: '#FF0000' },
  { name: 'BLUE', hex: '#0000FF' },
  { name: 'GREEN', hex: '#00FF00' },
  { name: 'YELLOW', hex: '#FFFF00' },
  { name: 'PURPLE', hex: '#FF00FF' },
  { name: 'ORANGE', hex: '#FFB020' },
  { name: 'PINK', hex: '#FFC0CB' },
  { name: 'BROWN', hex: '#8B4513' },
]
/** The phone's ShapeType values. */
export const CM_SHAPES = ['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon']

/** generateAdaptiveColorShapeConfig, Beginner..Expert as Easy..Master; time and lives from the shared phone table. */
export const CM_LEVELS = {
  1: { totalChallenges: 8, complexityLevel: 1 },
  2: { totalChallenges: 10, complexityLevel: 2 },
  3: { totalChallenges: 12, complexityLevel: 3 },
  4: { totalChallenges: 15, complexityLevel: 4 },
  5: { totalChallenges: 20, complexityLevel: 5 },
}
export const FEEDBACK_MS = 1500

export const colorMatchConfig = (level) => {
  const lv = levelOf(level)
  return { ...CM_LEVELS[lv], timeLimit: PHONE_LEVELS[lv].timeLimit, lives: PHONE_LEVELS[lv].lives }
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)]

/** Colours that are easy to confuse with each one; used for the harder no-match words at higher levels. */
export const CM_SIMILAR = {
  RED: ['ORANGE', 'PINK', 'BROWN'],
  BLUE: ['PURPLE', 'GREEN'],
  GREEN: ['YELLOW', 'BLUE'],
  YELLOW: ['ORANGE', 'GREEN'],
  PURPLE: ['PINK', 'BLUE'],
  ORANGE: ['YELLOW', 'RED', 'BROWN'],
  PINK: ['PURPLE', 'RED'],
  BROWN: ['ORANGE', 'RED'],
}

/** At most this many YES (or NO) answers in a row, so a short game never turns into all matches or all no-matches. */
export const CM_MAX_RUN = 3

const byName = (name) => CM_COLORS.find((c) => c.name === name)

/**
 * One challenge. Every level is about half matches and half no-matches, picked at random (the phone's
 * generateAdaptiveChallenge only ever made matches at its two lowest levels, so Easy and Medium were all YES).
 * `recent` is the list of earlier isMatch values; after CM_MAX_RUN of the same answer the other kind is forced.
 *
 * Difficulty rises with the level:
 *  - Easy: a match is the word in its own colour; a no-match word is written in its own (different) colour.
 *  - Medium: inks start to vary (half of the matches use another ink).
 *  - Hard: matches always use another ink (Stroop); half of the no-match words are a similar hue (RED vs ORANGE).
 *  - Expert / Master: most no-match words are a similar hue, and often written in the shape's own colour, so the ink
 *    looks right while the word is wrong.
 */
export function generateChallenge(level, rng = Math.random, recent = []) {
  const { complexityLevel: cx } = colorMatchConfig(level)
  const shape = pick(CM_COLORS, rng)
  const shapeType = pick(CM_SHAPES, rng)
  const base = { shapeColor: shape.hex, shapeColorName: shape.name, shapeType }
  const others = CM_COLORS.filter((c) => c.name !== shape.name)

  let isMatch = rng() < 0.5
  const tail = recent.slice(-CM_MAX_RUN)
  if (tail.length === CM_MAX_RUN && tail.every((m) => m === tail[0])) isMatch = !tail[0]

  if (isMatch) {
    const otherInk = cx >= 3 || (cx === 2 && rng() < 0.5)
    return { ...base, word: shape.name, ink: otherInk ? pick(others, rng).hex : shape.hex, isMatch: true }
  }

  const similarChance = [0, 0, 0, 0.5, 0.7, 0.9][cx]
  const word = rng() < similarChance ? byName(pick(CM_SIMILAR[shape.name], rng)) : pick(others, rng)
  let ink
  if (cx === 1) ink = word.hex // word and ink agree, both clearly another colour
  else if (cx === 2) ink = rng() < 0.5 ? word.hex : pick(CM_COLORS, rng).hex
  else if (cx === 3) ink = pick(CM_COLORS, rng).hex
  else ink = rng() < (cx === 4 ? 0.5 : 0.7) ? shape.hex : pick(CM_COLORS, rng).hex // Stroop lure: ink matches the shape
  return { ...base, word: word.name, ink, isMatch: false }
}

export const isRightAnswer = (challenge, saidYes) => saidYes === challenge.isMatch

/** The phone's per-answer score (it calls calculateUnifiedAdaptiveScore with type colorShapeMatching). */
export { unifiedScore } from './phoneLevels.js'
