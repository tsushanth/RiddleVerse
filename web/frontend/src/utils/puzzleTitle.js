// Page titles for /puzzle/<type>. Names follow the phone app where it has the game (Android PuzzleTypeNames.kt,
// QuizCategories.kt, NewGameInfo.kt), otherwise the web home page. Lookups ignore case, '_', '-' and spaces, so camelCase
// aliases ("memoryStory") and separators ("geography_cities") find the same entry. A key with no entry is never shown raw:
// humanizeType() title-cases it and splits glued words ("colorshapematching" -> "Color Shape Matching"), as the phone does.

export const puzzleTypeNames = {
  // general and Q&A
  trivia: 'Trivia',
  multiplechoice: 'Multiple Choice',
  daily: 'Daily Challenge', // /puzzle/daily redirects to /daily
  qa: 'Q&A',
  riddle: 'Riddles',
  riddles: 'Riddles',
  storypuzzle: 'Story Puzzle',
  oddoneout: 'Odd One Out',
  musicidentification: 'Music Match', // phone: cat_musicidentification_title
  multimatchmusic: 'Music Match',
  geographycities: 'City Geography',
  geographycountries: 'Country Geography',
  // words
  anagram: 'Anagram',
  jumble: 'Jumble',
  synonym: 'Synonyms',
  synonyms: 'Synonyms',
  synonymgrouping: 'Synonyms',
  antonym: 'Antonyms',
  antonyms: 'Antonyms',
  antonymballoon: 'Antonym Balloons',
  wordprefix: 'Word Prefixes',
  letterset: 'Letter Search',
  wordsnake: 'Word Snake',
  wordsearch: 'Word Search',
  crossword: 'Crossword',
  crypto: 'Word Crypto',
  cryptoword: 'Word Crypto',
  sentencetransitions: 'Sentence Transitions',
  contextswitch: 'Context Switch',
  progressivereveal: 'Progressive Reveal',
  // math
  math: 'Math',
  mathexpression: 'Math Expression',
  numbersequence: 'Number Sequence',
  numbersum: 'Number Sum',
  mathcomparison: 'Math Comparison',
  mathestimation: 'Estimation',
  estimation: 'Estimation',
  percentage: 'Percentage',
  average: 'Average',
  division: 'Division',
  subtraction: 'Subtraction',
  discountprice: 'Discounts',
  tipbubble: 'Tip Calculation',
  subscription: 'Best Value',
  conversion: 'Conversion',
  dualcard: 'Dual Card Logic',
  // memory and focus
  memorystory: 'Story Recall',
  memoryretention: 'Listen & Learn',
  memorypreviouspair: 'Memory Pairs',
  memorysequencing: 'Timeline Puzzle',
  memoryprevioussingle: 'Memory Match',
  memorysquares: 'Visual Memory',
  triangledotmemory: 'Triangle Memory',
  uniqueobject: 'Unique Object',
  colortextmatching: 'Color Match',
  // visual
  colorshapematching: 'Pair Match', // flip-card pairs; not the phone's Color Shape Match (colormatching)
  imagepuzzle: 'Image Puzzle',
  waldo: 'Find It',
  symmetry: 'Symmetry',
  realorai: 'Real or AI',
  whichisreal: 'Real or AI',
  // grid, classic, spatial and word games (same names on the phone)
  sudoku: 'Sudoku',
  binarygrid: 'Binary Grid',
  cagemath: 'Cage Math',
  signgrid: 'Sign Grid',
  tilemerge: 'Tile Merge',
  slidetiles: 'Slide Tiles',
  lightflip: 'Light Flip',
  safesweep: 'Safe Sweep',
  disctower: 'Disc Tower',
  flowpuzzle: 'Flow Puzzle',
  pixellogic: 'Pixel Logic',
  tubetint: 'Tube Tint',
  piecepack: 'Piece Pack',
  crateshift: 'Crate Shift',
  conduit: 'Conduit',
  trail: 'Trail',
  crowns: 'Crowns',
  wordguess: 'Word Guess',
  wordladder: 'Word Ladder',
  letterballoons: 'Letter Balloons',
  wordhive: 'Word Hive',
  linkup: 'Linkup',
  codecracker: 'Code Cracker',
}

const normalize = (key) => String(key || '').toLowerCase().replace(/[_\-\s]+/g, '')

// Words that appear glued together in all-lowercase keys (Android PuzzleTypeNames.VOCAB, plus a few web-only words).
const VOCAB = new Set(`ai and antonym antonyms anagram average balloon balloons binary cage card cities city code color colour comparison
conduit connotation context conversion country countries cracker crate crossword crypto deflector differences disc discounts division
dot dual estimation expression find flip flow geography grid guess hive image images identification ladder letter light logic match
matching math memory merge music number numbers object or pack pair percentages piece pinball pixel prefix previous progressive puzzle
purchasing quiz real reveal revelation retention safe search sentence sequence sequencing set shape shift sign single slide snake
squares story subtraction sudoku sum swipe switch symbol symmetry synonym synonyms text tile tiles tint tip tipping tower train
transitions triangle trivia tube unique vortex waldo word words routing sweep visual audio listen learn timeline pairs singles mine
mines peg pegs grouping odd one out price bubble subscription crowns trail link up jumble riddle riddles tint`.split(/\s+/))

/** Fewest-words split of an all-lowercase blob using VOCAB; the blob itself if it cannot be fully covered. */
export function segment(blob) {
  const best = [[]]
  for (let end = 1; end <= blob.length; end++) {
    let cand = null
    for (let start = 0; start < end; start++) {
      const head = best[start]
      if (!head) continue
      const w = blob.slice(start, end)
      if (!VOCAB.has(w)) continue
      if (!cand || head.length + 1 < cand.length) cand = [...head, w]
    }
    best[end] = cand
  }
  return best[blob.length] || [blob]
}

const splitCamel = (token) => token.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=\D)(?=\d)|(?<=\d)(?=\D)/)
const titleCase = (w) => (w.toLowerCase() === 'ai' ? 'AI' : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())

/** Readable Title Case for any type key. Never returns the raw key or an empty string. */
export function humanizeType(rawKey) {
  const cleaned = String(rawKey || '').trim().replace(/^[^A-Za-z0-9]+/, '')
  if (!cleaned) return 'Puzzle'
  const tokens = cleaned.split(/[_\-\s]+/).filter(Boolean).flatMap(splitCamel)
    .flatMap((t) => (/^[a-z]+$/.test(t) && t.length > 4 ? segment(t) : [t]))
  return tokens.map(titleCase).join(' ')
}

/** The listed name for a type, or null when it has no entry. */
export function knownPuzzleTitle(type, names = puzzleTypeNames) {
  if (names[type]) return names[type]
  const key = normalize(type)
  return names[key] || Object.entries(names).find(([k]) => normalize(k) === key)?.[1] || null
}

/** The title for a /puzzle/<type> page. `names` lets a page add entries (the web game families merge theirs). */
export function puzzleTitle(type, names = puzzleTypeNames) {
  return knownPuzzleTitle(type, names) || humanizeType(type)
}
