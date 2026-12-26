import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useMutation } from '@tanstack/react-query'
import { api } from '../services/api'
import { trackEvent } from '../services/firebase'
import { currentTheme as colorShapeTheme } from '../components/puzzles/colorShapeThemes.js'
import { useGameContext } from '../context/GameContext'
import {
  ArrowLeft, Trophy, Loader2, RefreshCw, SkipForward, Check, X
} from 'lucide-react'
import ShareButton from '../components/ShareButton'
import DifficultySelector from '../components/DifficultySelector'
import { initialLevel, saveLevel } from '../utils/savedLevel'
import { easierFallback } from '../utils/difficultyFallback.js'
import { withChosenLevel } from '../utils/puzzleLevel.js'
import { POOL_TYPES, nextPoolPuzzle } from '../components/puzzles/pool/poolSource.js'
import { withLevelGrid } from '../components/puzzles/imagepuzzle/levelGrid.js'
import { playableNumberSequence } from '../components/puzzles/numberSequenceData.js'
import { playableMathExpression } from '../components/puzzles/mathExpressionData.js'
import { reportWebFailure } from '../utils/failureReporter'
import PuzzleRenderer, { typeMap } from '../components/puzzles/PuzzleRenderer'
import TutorialHelp from '../components/tutorial/TutorialHelp'
import { readDailyCache, writeDailyCache } from '../utils/dailyCache'
import { isVisualType } from '../components/puzzles/visual/visualLogic.js' // web picture games
import { nextVisualPuzzle } from '../components/puzzles/visual/visualSource.js'

// Puzzle type display names (utils/puzzleTitle.js: phone names, then web names; unknown keys are title-cased, never raw).
// Game families merge their own names below.
import { puzzleTypeNames, puzzleTitle } from '../utils/puzzleTitle.js'
import GameIcon from '../components/gameIcons/GameIcon'
// web picture games (phone names)
Object.assign(puzzleTypeNames, { find_object: 'Find Object', waldopuzzle: 'Find It', find_differences: 'Find Differences', imagequestion: 'Image Questions', imagematch: 'Image Match' })
// --- web word puzzles (feat/web-puzzles-word) ---
import { wordPuzzleNames, WORD_PUZZLE_TYPES } from '../components/puzzles/word/wordPuzzleRegistry.js'
Object.assign(puzzleTypeNames, wordPuzzleNames)
// --- end web word puzzles ---

// --- web classic puzzles (feat/web-puzzles-classic) ---
import { classicTypeNames, isClassicType } from '../components/puzzles/classic/classicRegistry'
Object.assign(puzzleTypeNames, classicTypeNames)

// web/game-linkup
Object.assign(puzzleTypeNames, { linkup: 'Linkup' })

// --- web spatial puzzles (feat/web-puzzles-spatial) ---
Object.assign(puzzleTypeNames, { pixellogic: 'Pixel Logic', tubetint: 'Tube Tint', piecepack: 'Piece Pack', crateshift: 'Crate Shift', conduit: 'Conduit' })
Object.assign(puzzleTypeNames, { trail: 'Trail' }) // web/game-trail
// Phone-game ports (Word Crypto, Discounts, Percentage, Tip Calculation, Purchasing, Progressive Reveal): phone names, local puzzles
import { phonePortNames, phonePortPuzzle } from '../components/puzzles/phoneports/phonePortsRegistry.js'
Object.assign(puzzleTypeNames, phonePortNames)

// phone ports (mathgeo)
import { mathgeoTypeNames, MATHGEO_TYPES } from '../components/puzzles/mathgeo/registry.jsx'
Object.assign(puzzleTypeNames, mathgeoTypeNames)
// Phone memory games generated in the browser (Memory Pairs, Image Vortex)
import { localPhonePuzzle, phoneMemoryNames } from '../components/puzzles/phonememory/localPuzzles.js'
Object.assign(puzzleTypeNames, phoneMemoryNames)

// Web puzzle type -> the type its puzzles are stored under, when the two differ (the daily set has none for the web name).
const STORED_AS = { cryptoword: 'crypto' }

// ---------------------------------------------------------------------------
// Daily puzzle helpers — localStorage-based progress tracking
// ---------------------------------------------------------------------------
const DAILY_PROGRESS_KEY = 'rv_daily_progress'

function todayUTC() {
  return new Date().toISOString().split('T')[0]
}

function difficultyLabel(level) {
  return level === 1 ? 'easy' : level === 2 ? 'medium' : 'hard'
}

/** Get the current progress index for type+difficulty today. */
function getProgressIndex(type, difficulty) {
  try {
    const raw = localStorage.getItem(DAILY_PROGRESS_KEY)
    if (!raw) return 0
    const progress = JSON.parse(raw)
    if (progress.date !== todayUTC()) return 0
    return progress.indices?.[`${type}_${difficulty}`] || 0
  } catch {
    return 0
  }
}

/** Advance the progress index for type+difficulty today. */
function advanceProgress(type, difficulty) {
  try {
    const today = todayUTC()
    const raw = localStorage.getItem(DAILY_PROGRESS_KEY)
    let progress = raw ? JSON.parse(raw) : { date: today, indices: {} }
    if (progress.date !== today) progress = { date: today, indices: {} }
    const key = `${type}_${difficulty}`
    progress.indices[key] = (progress.indices[key] || 0) + 1
    localStorage.setItem(DAILY_PROGRESS_KEY, JSON.stringify(progress))
    return progress.indices[key]
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

// type+difficulty pairs whose day set came back empty this visit (asked once, not on every round)
const emptyDaySets = new Set()

/** Next puzzle from the day's set for one difficulty: the local cache, else the daily endpoint. Null when it has none. */
async function dailyPuzzleFor(type, diff) {
  const cached = readDailyCache(type, diff, todayUTC())
  if (cached && cached.length > 0) {
    const idx = getProgressIndex(type, diff) % cached.length
    advanceProgress(type, diff)
    return cached[idx]
  }
  const emptyKey = `${todayUTC()}:${type}:${diff}`
  if (emptyDaySets.has(emptyKey)) return null
  try {
    const res = await api.fetchDailyPuzzles([type], diff)
    if (res.success && res.puzzles?.[type]?.length > 0) {
      writeDailyCache(res.date, res.puzzles, diff)
      const puzzles = res.puzzles[type]
      const idx = getProgressIndex(type, diff) % puzzles.length
      advanceProgress(type, diff)
      return puzzles[idx]
    }
    if (res.success) emptyDaySets.add(emptyKey)
  } catch (err) {
    console.warn('Daily endpoint failed, falling back to legacy:', err)
  }
  return null
}

// Pair Match (colorshapematching): which symbol theme the player had on (Shapes, Animals, ...), on its game events.
const themeParams = (type) => (type === 'colorshapematching' ? { theme: colorShapeTheme() } : {})

export default function PuzzlePage() {
  const { type } = useParams()
  const navigate = useNavigate()
  const { coins, addCoins } = useGameContext()

  const [puzzle, setPuzzle] = useState(null)
  const [result, setResult] = useState(null) // 'correct' | 'incorrect' | 'showed' | null
  const [userAnswer, setUserAnswer] = useState('')
  const [score, setScore] = useState(parseInt(localStorage.getItem('userScore') || '0'))
  const [streak, setStreak] = useState(0)
  const [coinAnimation, setCoinAnimation] = useState(false)
  // Every level is open; the page reopens on the level last chosen for this game.
  const title = puzzleTitle(type, puzzleTypeNames)
  useEffect(() => {
    const before = document.title
    document.title = `${title} | RiddleVerse`
    return () => { document.title = before }
  }, [title])

  const [difficulty, setDifficultyState] = useState(() => initialLevel(() => localStorage, type))
  const setDifficulty = useCallback((level) => {
    setDifficultyState(level)
    saveLevel(() => localStorage, type, level)
  }, [type])

  /**
   * Serve the next puzzle from the daily cache (localStorage) or fetch from server.
   * Progress is tracked locally — no Firebase round-trip.
   */
  const loadNextPuzzle = useCallback(async () => {
    const diff = difficultyLabel(difficulty)
    const ported = phonePortPuzzle(type, difficulty) // played at the chosen level, as on the phone
    if (ported) return ported
    const phoneLocal = localPhonePuzzle(type, difficulty) // generated in the browser for the chosen level, as on the phone
    if (phoneLocal) return phoneLocal
    // Logic (classic) games build their own boards in the browser and read only the level from the puzzle object
    // (tierFromPuzzle: level 1..5 -> tier 0..4). A stored server row would carry a label instead ('easy' -> tier 1), so
    // Flow Puzzle's old rows made Easy open the 6x6 board and Medium and Hard the same 8x8 one.
    if (isClassicType(type)) return { puzzleId: `local-${type}-${Date.now()}`, puzzleType: type, difficulty }
    // Letter Balloons picks its word in the browser from the level (as on the phone); the server has no rows for it, so the
    // day-set and legacy calls only cost a round trip and a 404 in the console on every round.
    // Pair Match (colorshapematching) deals its board in the browser too (2026-12-23: the day set is [] and the legacy endpoint answers 404).
    if (type === 'letterballoons' || type === 'colorshapematching') return { puzzleId: `local-${type}-${Date.now()}`, puzzleType: type, difficulty }
    // Music Match fetches its own round (stored phone puzzle + fresh Deezer / iTunes previews) for the chosen level; the day set
    // and legacy endpoint would hand it rows whose audio is an old uploaded copy.
    if (type === 'musicidentification' || type === 'multimatchmusic') return { puzzleId: `local-music-${Date.now()}`, puzzleType: 'musicidentification', difficulty, level: difficulty }

    // Anagram: served from the bundled word bank through a no-repeat selector (shuffle bag per page session, the last
    // words seen remembered across sessions). The server's day set is 10 puzzles with duplicate rows and its hints
    // can contain the answer. If the bank cannot load, fall through to the server path below.
    if (type === 'anagram' || type === 'jumble') {
      try {
        const { nextAnagramPuzzle } = await import('../components/puzzles/anagram/anagramSource.js')
        const own = nextAnagramPuzzle(diff)
        if (own) return own
      } catch (err) {
        console.warn('Anagram bank unavailable, using the server set:', err)
      }
    }

    // Picture games: the phone's server rows at the selected level (1..5); none -> the usual path below.
    if (isVisualType(type)) {
      const own = await nextVisualPuzzle(type, difficulty).catch(() => null)
      if (own) return own
    }

    // Image puzzle: every distinct picture of the chosen difficulty once, in a shuffled order kept on this device, before any
    // repeats (imagepuzzle/imagePuzzleSource.js). The day's set below cycled 5 puzzles with a modulo, so the same pictures came
    // back in a loop, and the server's per-player queue walks rows with many copies of one picture (medium: 13,177 rows, 504
    // pictures). If the pool cannot be reached, fall through to the day's set.
    if (type === 'imagepuzzle') {
      try {
        const { nextImagePuzzle } = await import('../components/puzzles/imagepuzzle/imagePuzzleSource.js')
        const own = await nextImagePuzzle(diff)
        if (own) return own
      } catch (err) {
        console.warn('Image puzzle pool unavailable, using the day set:', err)
      }
    }

    // Games that used to cycle a small day set: every distinct puzzle once, in a shuffled order kept on this device, before
    // any repeats (puzzles/pool/poolSource.js), at the chosen difficulty or the nearest easier one that has puzzles. If the
    // pool cannot be reached, fall through to the day set.
    if (POOL_TYPES.has(type)) {
      try {
        for (const d of easierFallback(diff)) {
          const own = await nextPoolPuzzle(type, d)
          if (own) return own
        }
      } catch (err) {
        console.warn('Puzzle pool unavailable, using the day set:', err)
      }
    }

    // The day's set for the chosen difficulty, else the nearest easier one that has puzzles: some games have none at a
    // level (crossword has no hard puzzles), and with every level open that page would otherwise say it could not load.
    for (const d of easierFallback(diff)) {
      const found = await dailyPuzzleFor(type, d)
      if (found) return found
    }

    // Final fallback — legacy single-puzzle endpoint
    const legacy = await api.fetchNextPuzzle(type, { difficulty: diff })
    if (legacy.success && legacy.puzzleData) return legacy.puzzleData
    // The web tile's name can differ from the type the puzzles are stored under (Cryptoword: the backend's type is 'crypto')
    const stored = STORED_AS[type]
    if (stored) {
      const alt = await api.fetchNextPuzzle(stored, { difficulty: diff })
      if (alt.success && alt.puzzleData) return alt.puzzleData
    }
    return null
  }, [type, difficulty])

  // Each load carries a number; only the latest one may set the puzzle. useMutation runs onSuccess for every reply, so a
  // slow reply for the previous level (or an earlier Next) could land after the new one and put the old board back.
  const loadSeq = useRef(0)

  // Fetch puzzle mutation (wraps loadNextPuzzle)
  const fetchPuzzleMutation = useMutation({
    // Image puzzle: Expert and Master cut the picture finer than its stored board (levelGrid.js), whichever source served it
    mutationFn: async () => {
      // Number Sequence: a readable server row, else a sequence generated for the chosen level (the server has none today),
      // so the page never shows the empty placeholder (just ", ?"). An unreadable row is reported and skipped. A failed
      // server call (a 429 page that is not JSON, no network) also gets a generated sequence instead of onError's placeholder.
      if (type === 'numbersequence') {
        const next = await loadNextPuzzle().catch(() => null)
        return playableNumberSequence(next, difficulty, {
          onUnreadable: (row) => reportWebFailure('puzzle-data:numbersequence', new Error('unreadable number sequence row skipped'), { puzzleId: row?.puzzleId }),
        })
      }
      // Math Expression: the server has no rows and no generator for it (2026-12-22: the day set is [] at every level and
      // /fetch-next-puzzle-ios answers 404), so the page got its empty placeholder and the card was blank. The expression is
      // generated in the browser for the chosen level, with no server calls: those only returned nothing, logged a 404, and a
      // slow reply for the previous level could land after the new one. If rows are ever stored, pass the row in here instead
      // of null: playableMathExpression plays a row only when its answer checks out.
      if (typeMap[type] === 'mathexpression') return playableMathExpression(null, difficulty)
      const next = await loadNextPuzzle()
      if (type === 'imagepuzzle') return withLevelGrid(next, difficulty)
      return withChosenLevel(next, difficulty) // rows exist only up to hard: keep the chosen Expert / Master level on them
    },
    onSuccess: (data, seq) => {
      if (seq !== loadSeq.current) return
      if (data) {
        setPuzzle(data)
        setResult(null)
        setUserAnswer('')
        trackEvent('puzzle_loaded', { puzzle_type: type, ...themeParams(type) })
      } else {
        // No data — set a minimal puzzle object so client-side generators can take over
        setPuzzle({
          puzzleId: `local-${type}-${Date.now()}`,
          puzzleType: type,
          question: '',
          answer: '',
          hint: '',
          options: [],
          timer: '1:30',
          difficulty: difficulty || 'medium',
        })
        setResult(null)
        setUserAnswer('')
      }
    },
    onError: (error, seq) => {
      if (seq !== loadSeq.current) return
      console.error('Error fetching puzzle:', error)
      // On error, also allow client-side generation
      setPuzzle({
        puzzleId: `local-${type}-${Date.now()}`,
        puzzleType: type,
        question: '',
        answer: '',
        hint: '',
        options: [],
        timer: '1:30',
        difficulty: difficulty || 'medium',
      })
      // Clear the last answer too, as onSuccess does: otherwise its result card stays up and hides the new board.
      setResult(null)
      setUserAnswer('')
    }
  })

  // Check answer mutation (for QA-style puzzles that need server validation)
  const checkAnswerMutation = useMutation({
    mutationFn: ({ question, expectedAnswer, guessedAnswer }) =>
      api.checkAnswer(question, expectedAnswer, guessedAnswer, type),
    onSuccess: (data) => {
      if (data.correct) {
        handleCorrect()
      } else {
        handleIncorrect()
      }
    }
  })


  const loadPuzzle = () => fetchPuzzleMutation.mutate(++loadSeq.current)

  // Load initial puzzle (re-fetch when type or difficulty changes)
  useEffect(() => {
    loadPuzzle()
  }, [type, difficulty])

  // --- Answer handlers ---

  const handleCorrect = useCallback(() => {
    setResult('correct')
    const newScore = score + 10
    setScore(newScore)
    setStreak((prev) => prev + 1)
    localStorage.setItem('userScore', newScore.toString())
    addCoins(10, `Correct answer: ${title}`)
    setCoinAnimation(true)
    setTimeout(() => setCoinAnimation(false), 2000)
    trackEvent('puzzle_solved', { puzzle_type: type, score: newScore, ...themeParams(type) })
  }, [score, type, addCoins])

  const handleIncorrect = useCallback(() => {
    setResult('incorrect')
    setStreak(0)
    trackEvent('puzzle_failed', { puzzle_type: type, ...themeParams(type) })
  }, [type])

  /**
   * Called by puzzle renderers when the user answers.
   * For client-validated puzzles (trivia, anagram, wordsearch, etc.)
   */
  const handleAnswer = useCallback((isCorrect, answer, showedAnswer = false) => {
    setUserAnswer(answer || '')
    if (showedAnswer) {
      setResult('showed')
      trackEvent('answer_revealed', { puzzle_type: type, ...themeParams(type) })
    } else if (isCorrect) {
      handleCorrect()
    } else {
      handleIncorrect()
    }
  }, [handleCorrect, handleIncorrect, type])

  /**
   * Called by puzzle renderers that need server-side answer checking.
   */
  const handleSubmitToServer = useCallback((guessedAnswer) => {
    if (!puzzle) return
    setUserAnswer(guessedAnswer)
    checkAnswerMutation.mutate({
      question: typeof puzzle.question === 'string' ? puzzle.question : JSON.stringify(puzzle.question),
      expectedAnswer: typeof puzzle.answer === 'string' ? puzzle.answer : JSON.stringify(puzzle.answer),
      guessedAnswer,
    })
  }, [puzzle, checkAnswerMutation])

  const handleNextPuzzle = () => {
    loadPuzzle()
  }

  // The image puzzle gets a wider page so its board can be large, with the picture to match beside it, and a compact
  // layout (difficulty in the header line, streak beside the score) so the whole board and Check fit without scrolling.
  const compact = type === 'imagepuzzle'

  return (
    <div className={`${compact ? 'max-w-5xl' : 'max-w-2xl'} mx-auto space-y-4`}>
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className={compact ? 'flex flex-wrap items-center justify-between gap-x-4 gap-y-3' : 'flex items-center justify-between'}
      >
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 text-white/70 hover:text-white transition-colors"
        >
          <ArrowLeft size={20} />
          <span>Back</span>
        </button>

        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <GameIcon type={type} size={36} className="rounded-[9px]" />
          <span>{title}</span>
        </h1>

        {/* Compact difficulty: its own row on phones and tablets, in the header line on wide screens */}
        {compact && (
          <div className="order-last w-full lg:order-none lg:w-auto">
            <DifficultySelector compact currentLevel={difficulty} onSelect={setDifficulty} />
          </div>
        )}

        <div className="flex items-center gap-3 text-white">
          {compact && streak > 0 && (
            <span className="text-orange-400 text-sm font-medium" title={`${streak} streak`}>
              {'\uD83D\uDD25'} {streak}
            </span>
          )}
          <div className="flex items-center gap-1 relative">
            <span className="text-sm">{'\uD83D\uDCB0'}</span>
            <span className="font-semibold text-yellow-400 text-sm">{coins}</span>
            <AnimatePresence>
              {coinAnimation && (
                <motion.span
                  initial={{ opacity: 1, y: 0 }}
                  animate={{ opacity: 0, y: -30 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.5 }}
                  className="absolute -top-2 left-1/2 -translate-x-1/2 text-yellow-400 font-bold text-sm whitespace-nowrap"
                >
                  +10 {'\uD83D\uDCB0'}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          <div className="flex items-center gap-1">
            <Trophy size={18} className="text-yellow-400" />
            <span className="font-semibold">{score}</span>
          </div>
        </div>
      </motion.div>

      {/* How to play: always reachable, even while a puzzle is loading or showing its result */}
      <TutorialHelp type={type} surface="puzzle" typeMap={typeMap} className="flex justify-center" />

      {/* Difficulty Selector */}
      {!compact && (
        <DifficultySelector
          currentLevel={difficulty}
          onSelect={setDifficulty}
        />
      )}

      {/* Streak indicator (the compact layout shows it beside the score instead) */}
      {streak > 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          className={compact ? 'hidden' : 'text-center'}
        >
          <span className="bg-orange-500/20 text-orange-400 px-3 py-1 rounded-full text-sm font-medium">
            {'\uD83D\uDD25'} {streak} streak!
          </span>
        </motion.div>
      )}

      {/* Puzzle Card */}
      <motion.div
        key={puzzle?.puzzleId || 'loading'}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className={compact ? 'glass rounded-2xl p-3 lg:p-4 space-y-4' : 'glass rounded-2xl p-6 space-y-4'}
      >
        {/* Loading state */}
        {fetchPuzzleMutation.isPending && !puzzle && (
          <div className="flex flex-col items-center justify-center py-12">
            <Loader2 className="animate-spin text-white mb-4" size={40} />
            <p className="text-white/70">Loading puzzle...</p>
          </div>
        )}

        {/* Error state */}
        {fetchPuzzleMutation.isError && (
          <div className="text-center py-12">
            <p className="text-red-400 mb-4">Failed to load puzzle</p>
            <button
              onClick={loadPuzzle}
              className="flex items-center gap-2 mx-auto text-white bg-white/20 hover:bg-white/30 px-4 py-2 rounded-lg transition-colors"
            >
              <RefreshCw size={18} />
              Try Again
            </button>
          </div>
        )}

        {/* Active puzzle — delegate to type-specific renderer */}
        {puzzle && !result && (
          <PuzzleRenderer
            puzzleType={puzzle.puzzleType || type}
            puzzle={puzzle}
            onAnswer={handleAnswer}
            onSubmitToServer={handleSubmitToServer}
            isChecking={checkAnswerMutation.isPending}
          />
        )}

        {/* Result display */}
        <AnimatePresence>
          {result && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-4"
            >
              {/* Result banner */}
              <div
                className={`rounded-xl p-4 text-center ${
                  result === 'correct'
                    ? 'bg-green-500/20 border border-green-500/30'
                    : result === 'incorrect'
                    ? 'bg-red-500/20 border border-red-500/30'
                    : 'bg-gray-500/20 border border-gray-500/30'
                }`}
              >
                {result === 'correct' ? (
                  <>
                    <div className="flex items-center justify-center gap-2 text-green-400">
                      <Check size={24} />
                      <span className="text-xl font-bold">Correct! +10 points</span>
                    </div>
                    <motion.div
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: 0.3 }}
                      className="flex items-center justify-center gap-1 mt-2"
                    >
                      <span className="text-yellow-400 font-semibold">+10</span>
                      <span className="text-yellow-400">{'\uD83D\uDCB0'}</span>
                      <span className="text-yellow-400/70 text-sm">coins earned</span>
                    </motion.div>
                  </>
                ) : result === 'incorrect' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-center gap-2 text-red-400">
                      <X size={24} />
                      <span className="text-xl font-bold">Incorrect</span>
                    </div>
                    {userAnswer && (
                      <p className="text-white/70">
                        Your answer: <span className="text-white">{userAnswer}</span>
                      </p>
                    )}
                    {(() => {
                      // Don't show raw JSON answers for complex puzzle types that handle their own feedback
                      const selfHandledTypes = ['sudoku','binarygrid','cagemath','signgrid' /* web grid puzzles */,'realorai','which_is_real','synonyms','antonyms','synonymgrouping','antonymballoon','memorystory','memoryretention','memorysquares','memorypreviouspair','memoryprevioussingle','memorysequencing','uniqueobject','colorshapematching','triangledotmemory','symmetry','imagepuzzle','wordsearch','crossword','wordsnake','letterset','wordprefix', ...WORD_PUZZLE_TYPES /* web word puzzles */]
                      const answerStr = typeof puzzle.answer === 'string' ? puzzle.answer : JSON.stringify(puzzle.answer)
                      const isSelfHandled = selfHandledTypes.includes(type) || selfHandledTypes.includes(puzzle.puzzleType) || isClassicType(type) || type === 'linkup' || MATHGEO_TYPES.includes(typeMap[type]) || !!phonePortNames[type] // web classic puzzles, web/game-linkup, phone ports show their own answer
                      const isJsonAnswer = answerStr.startsWith('{') || answerStr.startsWith('[')
                      if (isSelfHandled || isJsonAnswer) return null
                      return (
                        <p className="text-white/70">
                          Correct answer:{' '}
                          <span className="text-green-400">{answerStr}</span>
                        </p>
                      )
                    })()}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(() => {
                      const selfHandledTypes = ['sudoku','binarygrid','cagemath','signgrid' /* web grid puzzles */,'realorai','which_is_real','synonyms','antonyms','synonymgrouping','antonymballoon','memorystory','memoryretention','memorysquares','memorypreviouspair','memoryprevioussingle','memorysequencing','uniqueobject','colorshapematching','triangledotmemory','symmetry','imagepuzzle','wordsearch','crossword','wordsnake','letterset','wordprefix', ...WORD_PUZZLE_TYPES /* web word puzzles */]
                      const answerStr = typeof puzzle.answer === 'string' ? puzzle.answer : JSON.stringify(puzzle.answer)
                      const isSelfHandled = selfHandledTypes.includes(type) || selfHandledTypes.includes(puzzle.puzzleType) || isClassicType(type) || type === 'linkup' || MATHGEO_TYPES.includes(typeMap[type]) || !!phonePortNames[type] // web classic puzzles, web/game-linkup, phone ports show their own answer
                      const isJsonAnswer = answerStr.startsWith('{') || answerStr.startsWith('[')
                      if (isSelfHandled || isJsonAnswer) return null
                      return (
                        <>
                          <p className="text-white/70">The answer is:</p>
                          <p className="text-white text-xl font-bold">{answerStr}</p>
                        </>
                      )
                    })()}
                  </div>
                )}
              </div>

              {/* Share button */}
              {result === 'correct' && (
                <div className="flex justify-center">
                  <ShareButton
                    title="RiddleVerse Challenge"
                    text={`I scored ${score} on ${title} in RiddleVerse! Can you beat me?`}
                    url={`https://puzzleverseai.com/puzzle/${type}?challenge=true`}
                  />
                </div>
              )}

              {/* Next puzzle button */}
              <button
                onClick={handleNextPuzzle}
                disabled={fetchPuzzleMutation.isPending}
                className="w-full flex items-center justify-center gap-2 bg-purple-500 hover:bg-purple-600 text-white font-semibold py-3 rounded-xl transition-colors"
              >
                {fetchPuzzleMutation.isPending ? (
                  <Loader2 className="animate-spin" size={20} />
                ) : (
                  <>
                    <SkipForward size={20} />
                    Next Puzzle
                  </>
                )}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
