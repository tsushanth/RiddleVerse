import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField, formatTime } from './puzzleUtils'
import { useTutorialOpen, activeNow } from '../../utils/tutorialPause.js'
import { useTabTitle } from './phonememory/useTabTitle.js'
import { ANIMALS, FIRST_SCREEN_MS, FEEDBACK_MS, levelOf, passed, pairMemoryScore, timeLimitSeconds } from './phonememory/memoryPairsLogic.js'

/**
 * Memory Pairs (type key `memorypreviouspair`): the phone's animal game. Screen 1 shows animals to remember; on every next
 * screen tap the animal that was on the screen before. Reads the stored-shape reader's output ({ screens }, { correctAnswers }),
 * which is what both a browser-generated puzzle (memoryPairsLogic.generatePairPuzzle) and a stored row become.
 * The function keeps the old component's name so the renderer registry stays the same.
 */
export default function MemoryPreviousPairPuzzle({ puzzle, onAnswer }) {
  const q = parseJsonField(puzzle.question) || {}
  const a = parseJsonField(puzzle.answer) || {}
  const screens = useMemo(() => (Array.isArray(q.screens) ? q.screens : []), [puzzle.question])
  const links = Array.isArray(a.correctAnswers) ? a.correctAnswers : []
  const level = levelOf(puzzle.level ?? puzzle.difficulty)
  const total = Math.max(0, screens.length - 1)
  const timerStr = formatTime(timeLimitSeconds(level, screens.length))

  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState(null)
  const [feedback, setFeedback] = useState(null) // null | 'right' | 'wrong'
  const [correct, setCorrect] = useState(0)
  const [streak, setStreak] = useState(0)
  const [bestStreak, setBestStreak] = useState(0)
  const [reactions, setReactions] = useState([])
  const [done, setDone] = useState(null) // null | { win, score }
  const screenStart = useRef(activeNow())
  const helpOpen = useTutorialOpen()
  useTabTitle('Memory Pairs')
  const stats = useRef({ correct: 0, bestStreak: 0, reactions: [] })
  stats.current = { correct, bestStreak, reactions }

  useEffect(() => {
    setIndex(0); setSelected(null); setFeedback(null); setCorrect(0); setStreak(0); setBestStreak(0); setReactions([]); setDone(null)
  }, [puzzle.puzzleId])

  useEffect(() => { screenStart.current = activeNow() }, [index])

  const finish = useCallback((win, label) => {
    const s = stats.current
    const score = pairMemoryScore({
      correct: s.correct, total, level, bestStreak: s.bestStreak, screenCount: screens.length,
      avgReactionMs: s.reactions.length ? s.reactions.reduce((x, y) => x + y, 0) / s.reactions.length : 3000,
      memoryLoads: s.reactions.map(() => screens[1]?.length || 0),
    })
    setDone({ win, score })
    setTimeout(() => onAnswer(win, label || `${s.correct}/${total} pairs recalled, score ${score}`), 1200)
  }, [total, level, screens, onAnswer])

  // Screen 1 is shown for 3 seconds, then the game moves on (paused while the how-to-play dialog is open).
  useEffect(() => {
    if (index !== 0 || done || helpOpen || screens.length < 2) return
    const t = setTimeout(() => setIndex(1), FIRST_SCREEN_MS)
    return () => clearTimeout(t)
  }, [index, done, helpOpen, screens.length])

  // After each answer: feedback for 1.5 seconds, then the next screen or the end.
  useEffect(() => {
    if (!feedback || done || helpOpen) return
    const t = setTimeout(() => {
      setFeedback(null)
      setSelected(null)
      if (index + 1 < screens.length) setIndex(index + 1)
      else finish(passed(stats.current.correct, total))
    }, FEEDBACK_MS)
    return () => clearTimeout(t)
  }, [feedback, done, helpOpen, index, screens.length, total, finish])

  const tap = (n) => {
    if (index === 0 || feedback || done) return
    const right = String(n) === String(links[index - 1])
    setSelected(n)
    setReactions((r) => [...r, activeNow() - screenStart.current])
    if (right) {
      setCorrect((c) => c + 1)
      setStreak((s) => { const v = s + 1; setBestStreak((b) => Math.max(b, v)); return v })
    } else setStreak(0)
    setFeedback(right ? 'right' : 'wrong')
  }

  const onTimeUp = useCallback(() => { if (!done) finish(false, 'timeout') }, [done, finish])

  if (screens.length < 2) return null
  const current = screens[index] || []
  const isFirst = index === 0
  const cols = current.length <= 3 ? current.length : current.length === 4 ? 2 : 3
  const size = current.length <= 3 ? 'w-24 h-24 sm:w-28 sm:h-28 text-5xl sm:text-6xl' : 'w-20 h-20 sm:w-24 sm:h-24 text-4xl sm:text-5xl'

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={timerStr} onTimeUp={onTimeUp} paused={!!done} />

      <div className="rounded-xl bg-white/10 px-4 py-3">
        <p className="text-white font-bold" data-testid="mp-instruction">
          {isFirst ? '🧠 Remember these animals!' : '🎯 Tap the animal that appeared in the previous screen'}
        </p>
        <div className="flex justify-between text-sm text-white/60 mt-1">
          <span>Screen {index + 1} of {screens.length}</span>
          <span>Memory load: {current.length} items</span>
        </div>
      </div>

      <div
        className="relative rounded-2xl overflow-hidden flex items-center justify-center py-8 min-h-[260px] sm:min-h-[300px]"
        style={{ background: 'linear-gradient(180deg, #87CEEB 0%, #90EE90 100%)' }}
      >
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-8" style={{ background: 'repeating-linear-gradient(100deg, #228B22 0 6px, transparent 6px 20px)' }} />
        <div className="relative grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} key={index}>
          {current.map((n) => {
            const animal = ANIMALS[n] || { name: `Animal ${n}`, emoji: '❓', color: '#999' }
            const mine = selected === n
            const bg = mine && feedback === 'right' ? '#15803D' : mine && feedback === 'wrong' ? '#B3261E' : `${animal.color}40`
            return (
              <motion.button
                key={n}
                type="button"
                aria-label={animal.name}
                disabled={isFirst || !!feedback || !!done}
                onClick={() => tap(n)}
                initial={{ y: 0 }}
                animate={{ y: [0, -14, 0] }}
                transition={{ duration: 0.8, repeat: 1, ease: 'easeInOut' }}
                className={`relative ${size} rounded-full flex items-center justify-center select-none ${isFirst ? 'cursor-default' : 'cursor-pointer hover:scale-105'} transition-transform`}
                style={{ backgroundColor: bg }}
              >
                <span aria-hidden="true">{animal.emoji}</span>
                {mine && feedback && (
                  <span className={`absolute -top-1 -right-1 w-8 h-8 rounded-full text-white text-lg font-bold flex items-center justify-center ${feedback === 'right' ? 'bg-green-700' : 'bg-red-700'}`}>
                    {feedback === 'right' ? '✓' : '✗'}
                  </span>
                )}
              </motion.button>
            )
          })}
        </div>
      </div>

      <div className="flex justify-between text-sm text-white/70 px-1">
        <span>Correct: {correct}/{total}</span>
        {bestStreak > 1 && <span>🔥 Best streak: {bestStreak}</span>}
      </div>

      {done && (
        <div className={`rounded-xl p-3 text-center font-semibold ${done.win ? 'bg-green-500/20 text-green-300' : 'bg-red-500/20 text-red-300'}`}>
          {done.win ? 'Well done!' : 'Not this time.'} {correct}/{total} pairs recalled · score {done.score}
        </div>
      )}
    </div>
  )
}
