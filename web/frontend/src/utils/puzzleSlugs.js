// /puzzle/<type> names with nothing to play under that name. Each one used to open a page that waited for server rows
// stored under the name, found none (the server stores none, and the browser has no generator for it) and showed
// "This puzzle could not be loaded". A value is another puzzle slug (/puzzle/<slug>) or, starting with '/', an app path.
//   riddle  -> riddles   no 'riddle' rows exist (and the daily AI fallback has no riddle generator); the Riddles game
//                        plays from the bundled riddle bank (a copy of the Android pack).
//   antonym, antonymballoon, antonymBalloon -> antonyms   the Antonym Balloons rows are stored as 'antonyms'.
//   synonym, synonymgrouping, synonymGrouping -> synonyms  the Synonym Grouping rows are stored as 'synonyms'.
//   sentenceTransitions -> sentencetransitions            the rows are stored under the lower-case name.
//   multiplechoice -> trivia   the renderer already plays it as Trivia; no rows are stored as 'multiplechoice'.
//   qa      -> riddles   the free-answer Q&A renderer; no 'qa' rows. Riddles is the free-answer game with content.
//   geography_cities, geography_countries -> /browse   on Android these are world-map placement games generated on the
//                        phone; the web has no map game and the server has no rows, so they go to the game list.
//   daily   -> /daily    'daily' is not a puzzle type; the Daily Challenge lives at /daily.
export const PUZZLE_SLUG_REDIRECTS = Object.freeze({
  riddle: 'riddles',
  antonym: 'antonyms',
  synonym: 'synonyms',
  antonymballoon: 'antonyms',
  antonymBalloon: 'antonyms',
  synonymgrouping: 'synonyms',
  synonymGrouping: 'synonyms',
  sentenceTransitions: 'sentencetransitions',
  multiplechoice: 'trivia',
  qa: 'riddles',
  geography_cities: '/browse',
  geography_countries: '/browse',
  daily: '/daily',
})

/** The slug or path to send /puzzle/<type> to, or null when the type is already the one to use. */
export function canonicalPuzzleSlug(type) {
  return Object.prototype.hasOwnProperty.call(PUZZLE_SLUG_REDIRECTS, type) ? PUZZLE_SLUG_REDIRECTS[type] : null
}

/** Where /puzzle/<type><search> goes, query string kept, or null to stay on the puzzle page. */
export function puzzleRedirectPath(type, search = '') {
  const to = canonicalPuzzleSlug(type)
  if (!to) return null
  return `${to.startsWith('/') ? to : `/puzzle/${to}`}${search}`
}
