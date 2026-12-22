import TriviaPuzzle from './TriviaPuzzle'
import QAPuzzle from './QAPuzzle'
import AnagramPuzzle from './AnagramPuzzle'
import WordSearchPuzzle from './WordSearchPuzzle'
import { useMemo } from 'react'
import { PuzzleErrorBoundary, PuzzleDataProblem } from './PuzzleFallback'
import { normalizeStoredPuzzle, readsStoredShape } from './storedShapes'
import CrosswordPuzzle from './CrosswordPuzzle'
import CryptowordPuzzle from './phoneports/CryptoGame' // Word Crypto, the phone game (phoneports/)
import SynonymGroupingPuzzle from './SynonymGroupingPuzzle'
import AntonymBalloonPuzzle from './AntonymBalloonPuzzle'
import MemoryStoryPuzzle from './MemoryStoryPuzzle'
import NumberSequencePuzzle from './NumberSequencePuzzle'
import MathExpressionPuzzle from './MathExpressionPuzzle'
import SentenceTransitionsPuzzle from './SentenceTransitionsPuzzle'
import ProgressiveRevealPuzzle from './phoneports/RevealGame' // Progressive Reveal, the phone game
import RealOrAiPuzzle from './RealOrAiPuzzle'
import ColorTextMatchingPuzzle from './ColorTextMatchingPuzzle'
import WordPrefixPuzzle from './WordPrefixPuzzle'
import LetterSetPuzzle from './LetterSetPuzzle'
import WordSnakePuzzle from './WordSnakePuzzle'
import UniqueObjectPuzzle from './UniqueObjectPuzzle'
// Bucket 1: DB-backed types
import MemoryRetentionPuzzle from './MemoryRetentionPuzzle'
import ImagePuzzlePuzzle from './ImagePuzzlePuzzle'
import MemoryPreviousPairPuzzle from './MemoryPreviousPairPuzzle'
import ImageVortexPuzzle from './ImageVortexPuzzle'
import SymbolSwipePuzzle from './SymbolSwipePuzzle'
import PinballDeflectorPuzzle from './PinballDeflectorPuzzle'
import ColorMatchingPuzzle from './ColorMatchingPuzzle'
import MusicMatchPuzzle from './MusicMatchPuzzle'
import MemorySequencingPuzzle from './MemorySequencingPuzzle'
import MemoryPreviousSinglePuzzle from './MemoryPreviousSinglePuzzle'
// Bucket 2: Math puzzles (client-side generated)
import NumberSumPuzzle from './NumberSumPuzzle'
import MathComparisonPuzzle from './MathComparisonPuzzle'
import MathEstimationPuzzle from './MathEstimationPuzzle'
import PercentagePuzzle from './phoneports/PercentageGame' // Percentage, the phone game
import AveragePuzzle from './AveragePuzzle'
import DivisionPuzzle from './DivisionPuzzle'
import SubtractionPuzzle from './SubtractionPuzzle'
import DiscountPricePuzzle from './phoneports/DiscountsGame' // Discounts (price ordering), the phone game
import TipBubblePuzzle from './phoneports/TipGame' // Tip Calculation, the phone game
import SubscriptionPuzzle from './phoneports/PurchasingGame' // Purchasing, the phone game
import ConversionPuzzle from './ConversionPuzzle'
// Bucket 2: Visual/Memory puzzles (client-side generated)
import ColorShapeMatchingPuzzle from './ColorShapeMatchingPuzzle'
import MemorySquaresPuzzle from './MemorySquaresPuzzle'
import TriangleDotMemoryPuzzle from './TriangleDotMemoryPuzzle'
import SymmetryPuzzle from './SymmetryPuzzle'
// Bucket 2: Interactive puzzles (client-side generated)
import ContextSwitchPuzzle from './ContextSwitchPuzzle'
import DualCardPuzzle from './DualCardPuzzle'

/**
 * Maps puzzle type string to the appropriate renderer component.
 *
 * Props passed through to each renderer:
 *   - puzzle: the full puzzleData object
 *   - onAnswer(isCorrect, userAnswer, showedAnswer?)
 *   - onSubmitToServer(guessedAnswer) — for types that use server-side checking
 *   - isChecking — whether server check is in progress
 */

// Type aliases: map various type strings to their canonical renderer key
const typeMap = {
  // Priority 1
  trivia: 'trivia',
  multiplechoice: 'trivia',
  daily: 'trivia', // daily challenges are typically trivia
  // Q&A-style (server-checked)
  qa: 'qa',
  riddle: 'qa',
  storypuzzle: 'qa',
  synonym: 'synonymgrouping',
  synonyms: 'synonymgrouping',
  antonym: 'antonymballoon',
  antonyms: 'antonymballoon',
  wordprefix: 'wordprefix',
  letterset: 'letterset',
  wordsnake: 'wordsnake',
  // Anagram
  anagram: 'anagram',
  jumble: 'anagram',
  // Grid-based
  wordsearch: 'wordsearch',
  crossword: 'crossword',
  // Priority 2
  cryptoword: 'cryptoword',
  crypto: 'cryptoword',
  synonymgrouping: 'synonymgrouping',
  synonymGrouping: 'synonymgrouping',
  antonymballoon: 'antonymballoon',
  antonymBalloon: 'antonymballoon',
  memorystory: 'memorystory',
  memoryStory: 'memorystory',
  // Dedicated memory types
  memoryretention: 'memoryretention',
  memoryRetention: 'memoryretention',
  memorypreviouspair: 'memorypreviouspair',
  memoryPreviousPair: 'memorypreviouspair',
  imagevortex: 'imagevortex',
  imageVortex: 'imagevortex',
  symbolswipe: 'symbolswipe',
  symbolSwipe: 'symbolswipe',
  pinballdeflector: 'pinballdeflector',
  pinballDeflector: 'pinballdeflector',
  colormatching: 'colormatching',
  colorMatching: 'colormatching',
  musicidentification: 'musicidentification',
  musicIdentification: 'musicidentification',
  multimatchmusic: 'musicidentification',
  memorysequencing: 'memorysequencing',
  memorySequencing: 'memorysequencing',
  memoryprevioussingle: 'memoryprevioussingle',
  memoryPreviousSingle: 'memoryprevioussingle',
  // Number / math
  numbersequence: 'numbersequence',
  numberSequence: 'numbersequence',
  math: 'trivia',
  mathexpression: 'mathexpression',
  mathExpression: 'mathexpression',
  // New math types
  numbersum: 'numbersum',
  numberSum: 'numbersum',
  mathcomparison: 'mathcomparison',
  mathComparison: 'mathcomparison',
  mathestimation: 'mathestimation',
  mathEstimation: 'mathestimation',
  estimation: 'mathestimation',
  percentage: 'percentage',
  average: 'average',
  division: 'division',
  subtraction: 'subtraction',
  discountprice: 'discountprice',
  discountPrice: 'discountprice',
  tipbubble: 'tipbubble',
  tipBubble: 'tipbubble',
  subscription: 'subscription',
  conversion: 'conversion',
  // Sentence / reveal
  sentencetransitions: 'sentencetransitions',
  sentenceTransitions: 'sentencetransitions',
  progressivereveal: 'progressivereveal',
  progressiveReveal: 'progressivereveal',
  realorai: 'realorai',
  realOrAi: 'realorai',
  which_is_real: 'realorai',
  whichisreal: 'realorai',
  colortextmatching: 'colortextmatching',
  colorTextMatching: 'colortextmatching',
  // Visual / Spatial
  colorshapematching: 'colorshapematching',
  colorShapeMatching: 'colorshapematching',
  memorysquares: 'memorysquares',
  memorySquares: 'memorysquares',
  triangledotmemory: 'triangledotmemory',
  triangleDotMemory: 'triangledotmemory',
  symmetry: 'symmetry',
  // Image puzzle
  imagepuzzle: 'imagepuzzle',
  imagePuzzle: 'imagepuzzle',
  waldo: 'imagepuzzle',
  // Interactive
  contextswitch: 'contextswitch',
  contextSwitch: 'contextswitch',
  dualcard: 'dualcard',
  dualCard: 'dualcard',
  // Misc
  oddoneout: 'trivia',
  uniqueobject: 'uniqueobject',
  // geography_cities, geography_countries: mathgeo/registry.jsx (phone map games)
}

const renderers = {
  trivia: TriviaPuzzle,
  qa: QAPuzzle,
  anagram: AnagramPuzzle,
  wordsearch: WordSearchPuzzle,
  crossword: CrosswordPuzzle,
  cryptoword: CryptowordPuzzle,
  synonymgrouping: SynonymGroupingPuzzle,
  antonymballoon: AntonymBalloonPuzzle,
  memorystory: MemoryStoryPuzzle,
  numbersequence: NumberSequencePuzzle,
  mathexpression: MathExpressionPuzzle,
  sentencetransitions: SentenceTransitionsPuzzle,
  progressivereveal: ProgressiveRevealPuzzle,
  realorai: RealOrAiPuzzle,
  colortextmatching: ColorTextMatchingPuzzle,
  wordprefix: WordPrefixPuzzle,
  letterset: LetterSetPuzzle,
  wordsnake: WordSnakePuzzle,
  uniqueobject: UniqueObjectPuzzle,
  // Bucket 1: DB-backed
  memoryretention: MemoryRetentionPuzzle,
  imagepuzzle: ImagePuzzlePuzzle,
  memorypreviouspair: MemoryPreviousPairPuzzle,
  imagevortex: ImageVortexPuzzle,
  symbolswipe: SymbolSwipePuzzle,
  pinballdeflector: PinballDeflectorPuzzle,
  colormatching: ColorMatchingPuzzle,
  musicidentification: MusicMatchPuzzle,
  memorysequencing: MemorySequencingPuzzle,
  memoryprevioussingle: MemoryPreviousSinglePuzzle,
  // Bucket 2: Math
  numbersum: NumberSumPuzzle,
  mathcomparison: MathComparisonPuzzle,
  mathestimation: MathEstimationPuzzle,
  percentage: PercentagePuzzle,
  average: AveragePuzzle,
  division: DivisionPuzzle,
  subtraction: SubtractionPuzzle,
  discountprice: DiscountPricePuzzle,
  tipbubble: TipBubblePuzzle,
  subscription: SubscriptionPuzzle,
  conversion: ConversionPuzzle,
  // Bucket 2: Visual/Memory
  colorshapematching: ColorShapeMatchingPuzzle,
  memorysquares: MemorySquaresPuzzle,
  triangledotmemory: TriangleDotMemoryPuzzle,
  symmetry: SymmetryPuzzle,
  // Bucket 2: Interactive
  contextswitch: ContextSwitchPuzzle,
  dualcard: DualCardPuzzle,
}

// Family registries are discovered by glob, so adding a game family never edits this file.
// Contract: a module at puzzles/<family>/registry.jsx or puzzles/<family>/<name>Registry.{js,jsx}
// exports `...TypeMap` (alias -> canonical key) and `...Renderers` (canonical key -> component).
// Keys must be unique across families (asserted by test/registry). Family modules load eagerly, as
// the old static imports did; each family keeps its own React.lazy for the heavy game code.
const registryModules = import.meta.glob('./*/*[Rr]egistry.{js,jsx}', { eager: true })

/** Pure merge step (exported for tests): `modules` is a path -> module-namespace map. */
export function mergeRegistries(modules, typeMapTarget, renderersTarget) {
  for (const path of Object.keys(modules).sort()) {
    for (const [name, value] of Object.entries(modules[path])) {
      if (/TypeMap$/.test(name)) Object.assign(typeMapTarget, value)
      else if (/Renderers$/.test(name)) Object.assign(renderersTarget, value)
    }
  }
}
mergeRegistries(registryModules, typeMap, renderers)

/**
 * Determines which renderer to use based on puzzle type and data shape.
 */
function resolveRenderer(puzzleType, puzzle) {
  // Direct lookup
  const canonical = typeMap[puzzleType]
  if (canonical && renderers[canonical]) {
    return renderers[canonical]
  }

  // Heuristic: if puzzle has options array with 2+ items, use trivia
  if (puzzle.options && puzzle.options.length >= 2) {
    return TriviaPuzzle
  }

  // Default fallback: QA
  return QAPuzzle
}

// Games that only play what the server sends (no generator in the browser). When the page found no puzzle and falls back to an
// empty one, they would show a timer over an empty board (or "null"): show the friendly fallback instead.
const NEEDS_SERVER_DATA = new Set(['trivia', 'qa', 'anagram', 'antonymballoon', 'synonymgrouping', 'letterset', 'wordsnake', 'sentencetransitions', 'uniqueobject'])

/** True for the page's empty fallback puzzle (no question, no answer, no options). */
export function isEmptyPuzzle(puzzle) {
  const blank = (v) => v === undefined || v === null || v === '' || v === '{}' || v === '[]' || (typeof v === 'object' && Object.keys(v).length === 0)
  return !puzzle || (blank(puzzle.question) && blank(puzzle.answer) && (!Array.isArray(puzzle.options) || puzzle.options.length === 0))
}

export default function PuzzleRenderer({ puzzleType, puzzle: served, onAnswer, onSubmitToServer, isChecking }) {
  const canonical = typeMap[puzzleType]
  // A few games have stored rows the component cannot read as they are (Conversion, the math family, the memory games):
  // storedShapes turns the stored shape into the component's, a math row with no usable answer into a local puzzle, and a
  // memory row with no way to check an answer into null (friendly fallback, never a game that passes everything).
  const puzzle = useMemo(
    () => (canonical && readsStoredShape(canonical) ? normalizeStoredPuzzle(canonical, served) : served),
    [canonical, served],
  )
  if (puzzle === null) {
    return <PuzzleDataProblem puzzleType={canonical} puzzle={served} detail="stored puzzle has no readable answer" />
  }
  const Component = resolveRenderer(puzzleType, puzzle)
  if (canonical && NEEDS_SERVER_DATA.has(canonical) && isEmptyPuzzle(puzzle)) {
    return <PuzzleDataProblem puzzleType={canonical} puzzle={puzzle} detail="no puzzle data from the server" />
  }

  // One bad puzzle must never blank the page: a render crash shows a message with Reload and Back to puzzles.
  return (
    <PuzzleErrorBoundary puzzleType={puzzleType} resetKey={puzzle?.puzzleId}>
      <Component
        puzzle={puzzle}
        onAnswer={onAnswer}
        onSubmitToServer={onSubmitToServer}
        isChecking={isChecking}
      />
    </PuzzleErrorBoundary>
  )
}

// Export for testing / direct use
export { resolveRenderer, typeMap, renderers }
