// Rules that keep Image Questions answerable only by looking at the picture. Pure functions (no network), unit-tested in
// test/imageQuestionRules.test.js and used by imageQuestionGenerator.js.
//
// Why (owner report 2026-12-22): rows asked "What color is the orange?" (answer: orange), "What color is the banana?"
// (yellow) - the answer is in the question or is common knowledge - and position questions whose object sat on a grid
// line, so Left vs Center was a coin toss. The same checks found every such row already stored (see docs/DEPLOYED.md).
import { isNormalizedBbox, bboxCenter, gridCell, nearGridLine } from '../../shared/imageGrid.mjs'

/** Words that name a colour. An object called by one of these ("orange", "lime", "gold coin") gives its colour away. */
export const COLOR_WORDS = Object.freeze([
  'red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'brown', 'black', 'white', 'gray', 'grey',
  'lime', 'lemon', 'gold', 'golden', 'silver', 'violet', 'lavender', 'peach', 'cream', 'olive', 'navy', 'teal', 'tan',
  'maroon', 'plum', 'rose', 'chocolate', 'coral', 'amber', 'indigo', 'ivory', 'turquoise', 'cyan', 'magenta', 'beige',
  'khaki', 'salmon', 'mint', 'cherry', 'charcoal', 'crimson', 'scarlet', 'emerald', 'ruby', 'sapphire',
])

/** Objects whose usual colour is common knowledge: asking it tests memory of the world, not of the picture. */
export const INTRINSIC_COLORS = Object.freeze({
  banana: ['yellow'], lemon: ['yellow'], corn: ['yellow'],
  apple: ['red', 'green'], tomato: ['red'], strawberry: ['red'], cherry: ['red'],
  orange: ['orange'], carrot: ['orange'], pumpkin: ['orange'],
  lime: ['green'], lettuce: ['green'], cucumber: ['green'], grass: ['green'], leaf: ['green'],
  toast: ['brown'], bread: ['brown'], chocolate: ['brown'],
  milk: ['white'], snow: ['white'], coal: ['black'], sky: ['blue'],
})

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'single', 'pair', 'couple', 'dozen']

const words = (s) => String(s ?? '').toLowerCase().match(/[a-z0-9]+/g) || []
const hasWord = (text, word) => words(text).includes(String(word ?? '').toLowerCase().trim())

/**
 * The name to ask about: the template's full noun ("watering can", "seed packet") without its colour adjective, so the
 * question names the object properly ("Where is the watering can?", not "Where is the can?") and never carries a colour.
 */
export function displayName(templateName, fallback = '') {
  const kept = words(templateName).filter((w) => !COLOR_WORDS.includes(w) || INTRINSIC_COLORS[w])
  // Keep a colour-named noun only when it is the noun itself ("orange"); its questions are then dropped as giveaways.
  return (kept.join(' ') || String(fallback || templateName || '').toLowerCase()).trim()
}

/** The object noun (last word) of a display name: "watering can" -> "can". */
const headNoun = (name) => words(name).pop() || ''

/**
 * Why a question would be a giveaway or nonsense, or null when it is fine. `q` is { type, question, answer, object }.
 *   colour_word  - a colour question about an object whose name is or contains a colour word, or whose text holds the answer
 *   intrinsic    - a colour question about an object whose usual colour is the answer (banana -> yellow)
 *   count_in_text- a counting question whose text holds the number or a quantity word
 *   answer_in_text - any other question whose text holds the whole answer
 */
export function giveawayReason(q) {
  const type = String(q?.type || '').toLowerCase()
  const text = String(q?.question || '')
  const answer = String(q?.answer ?? '').trim().toLowerCase()
  const object = String(q?.object || '').toLowerCase()
  if (!answer) return 'no_answer'
  if (type === 'color') {
    if (words(object).some((w) => COLOR_WORDS.includes(w)) || hasWord(text, answer)) return 'colour_word'
    const usual = INTRINSIC_COLORS[headNoun(object)] || words(object).flatMap((w) => INTRINSIC_COLORS[w] || [])
    if (usual.includes(answer)) return 'intrinsic'
    return null
  }
  if (type === 'counting' || type === 'count') {
    if (hasWord(text, answer) || words(text).some((w) => NUMBER_WORDS.includes(w))) return 'count_in_text'
    return null
  }
  if (type === 'location') return null // position names never appear in "Where is the X?"
  if (answer.length > 2 && text.toLowerCase().includes(answer)) return 'answer_in_text'
  return null
}

/**
 * Why a detected instance cannot carry a position question, or null when it can: the bbox is not a 0..1 fraction box
 * ('bad_bbox') or its centre is within the margin of a grid line ('near_line'). Same grid as the player's overlay.
 */
export function positionProblem(bbox) {
  if (!isNormalizedBbox(bbox)) return 'bad_bbox'
  const c = bboxCenter(bbox)
  if (nearGridLine(c.x, c.y)) return 'near_line'
  return null
}

/** The cell name for a valid bbox ("Top Left"), on the shared grid. */
export function positionOf(bbox) {
  const c = bboxCenter(bbox)
  return gridCell(c.x, c.y)
}
