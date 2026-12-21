// Stored rows for the games fixed in "fix/web-stored-shape-games" that the A/B fixtures do not cover.
// Shapes come from web/backend/services/puzzleGeneration.js (formatRandomizedPuzzleForStorage, storeJSONPuzzle default branch:
// question = JSON.stringify(<whole formatted puzzle>), answer = '') and the Android parsers; no live rows were sampled.
import * as FA from './generatorPayloadsA.mjs'

/** A Conversion row exactly as the default branch stores it: wrapper in question, "placeholder" inside it, answer column ''. */
export function conversionRow({ value1, unit1, value2, unit2, comparison }) {
  const hint = `Convert ${value1} ${unit1} to ${unit2}`
  const formatted = {
    question: JSON.stringify({ value1, unit1, value2, unit2, comparison, difficulty: 'medium', hint }),
    answer: 'placeholder', hint, difficulty: 'medium', options: [],
  }
  return {
    puzzleId: `conv-${value1}-${unit1}`, puzzleType: 'conversion', question: JSON.stringify(formatted), answer: '', hint,
    difficulty: 'medium', options: [], timer: '1:30',
  }
}

const story = JSON.parse(FA.payloads.memorystory.question)

/** Memory Story as the repo's store path writes it: the AI object in question, the answer column empty. */
export const memoryStoryEmptyAnswer = { ...FA.payloads.memorystory, puzzleId: 'story-empty-answer', answer: '' }

/** No correctItems anywhere and no answer: nothing can be checked. */
export const memoryStoryNoAnswer = (() => {
  const { correctItems, ...rest } = story
  return { ...FA.payloads.memorystory, puzzleId: 'story-no-answer', question: JSON.stringify(rest), answer: '' }
})()

/** An answer that is none of the options: nobody could ever pick a right one. */
export const memoryStoryAnswerNotInOptions = {
  ...FA.payloads.memorystory, puzzleId: 'story-bad-answer',
  question: JSON.stringify({ ...story, correctItems: ['a unicorn', 'a dragon'] }), answer: '',
}
