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

/**
 * generateAdaptiveChallenge. Scenario 0: right word in its own colour (match). 1: right word in another ink (still a match).
 * 2: another colour's word in any ink (no match). Level 1 only uses scenario 0, level 2 scenarios 0-1, higher levels all three.
 */
export function generateChallenge(level, rng = Math.random) {
  const { complexityLevel } = colorMatchConfig(level)
  const shape = pick(CM_COLORS, rng)
  const shapeType = pick(CM_SHAPES, rng)
  const scenario = complexityLevel === 1 ? 0 : complexityLevel === 2 ? Math.floor(rng() * 2) : Math.floor(rng() * 3)
  if (scenario === 0) return { shapeColor: shape.hex, shapeColorName: shape.name, shapeType, word: shape.name, ink: shape.hex, isMatch: true }
  if (scenario === 1) return { shapeColor: shape.hex, shapeColorName: shape.name, shapeType, word: shape.name, ink: pick(CM_COLORS.filter((c) => c.hex !== shape.hex), rng).hex, isMatch: true }
  return { shapeColor: shape.hex, shapeColorName: shape.name, shapeType, word: pick(CM_COLORS.filter((c) => c.name !== shape.name), rng).name, ink: pick(CM_COLORS, rng).hex, isMatch: false }
}

export const isRightAnswer = (challenge, saidYes) => saidYes === challenge.isMatch

/** The phone's per-answer score (it calls calculateUnifiedAdaptiveScore with type colorShapeMatching). */
export { unifiedScore } from './phoneLevels.js'
