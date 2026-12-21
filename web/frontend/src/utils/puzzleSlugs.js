// Old /puzzle/<type> names whose game lives under another slug. Each one used to open a page that waited for server rows
// stored under the old name, found none and showed "This puzzle could not be loaded":
//   riddle  -> riddles   no 'riddle' rows exist (and the daily AI fallback has no riddle generator); the Riddles game
//                        plays from the bundled riddle bank (a copy of the Android pack).
//   antonym -> antonyms  the rows are stored as 'antonyms'.
//   synonym -> synonyms  the rows are stored as 'synonyms'.
export const PUZZLE_SLUG_REDIRECTS = Object.freeze({
  riddle: 'riddles',
  antonym: 'antonyms',
  synonym: 'synonyms',
})

/** The slug to send /puzzle/<type> to, or null when the type is already the one to use. */
export function canonicalPuzzleSlug(type) {
  return Object.prototype.hasOwnProperty.call(PUZZLE_SLUG_REDIRECTS, type) ? PUZZLE_SLUG_REDIRECTS[type] : null
}
