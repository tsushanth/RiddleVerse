import { useState, useEffect, useRef, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import PuzzleTimer from './PuzzleTimer'
import DoneButton from './DoneButton'
import { createRoundEnd, doneAction, shouldNudge, helperText, IDLE_NUDGE_MS } from './roundEnd'
import { trackEvent } from '../../services/firebase'

const DONE_SEEN_KEY = 'rv_wordprefix_done_used'
const readDoneSeen = () => { try { return localStorage.getItem(DONE_SEEN_KEY) === '1' } catch { return false } }
const writeDoneSeen = () => { try { localStorage.setItem(DONE_SEEN_KEY, '1') } catch { /* private mode: helper just keeps showing */ } }

export default function WordPrefixPuzzle({ puzzle, onAnswer }) {
  // Parse answer data
  let answerData = {}
  try {
    answerData = typeof puzzle.answer === 'string' ? JSON.parse(puzzle.answer) : puzzle.answer || {}
  } catch { answerData = {} }

  const prefix = (typeof puzzle.question === 'string' && !puzzle.question.startsWith('{'))
    ? puzzle.question.toLowerCase()
    : ''
  const allWords = (answerData.allWords || []).map(w => ({
    ...w,
    word: (w.word || '').toLowerCase()
  }))
  const timeLimit = answerData.timeLimit || 120

  const [input, setInput] = useState('')
  const [foundWords, setFoundWords] = useState([])
  const [score, setScore] = useState(0)
  const [lastResult, setLastResult] = useState(null) // 'correct' | 'duplicate' | 'wrong' | 'not-prefix'
  const [done, setDone] = useState(false)
  const [endedBy, setEndedBy] = useState(null) // 'timer' | 'done'
  const [confirming, setConfirming] = useState(false) // zero-word "End anyway?" step
  const [idle, setIdle] = useState(false) // no new word for IDLE_NUDGE_MS
  const [doneSeen, setDoneSeen] = useState(readDoneSeen)
  const inputRef = useRef(null)

  // The round ends once, whether the clock runs out or the player presses Done. Refs keep the end handler stable (so the
  // timer's interval is not rebuilt on every keystroke) and always read the latest words.
  const foundRef = useRef([])
  const onAnswerRef = useRef(onAnswer)
  onAnswerRef.current = onAnswer
  const nudgedRef = useRef(false)
  const roundRef = useRef(null)
  if (!roundRef.current) {
    roundRef.current = createRoundEnd(
      (isCorrect, answer) => { setDone(true); onAnswerRef.current(isCorrect, answer) },
      () => foundRef.current,
    )
  }

  useEffect(() => {
    foundRef.current = []
    roundRef.current.reset()
    nudgedRef.current = false
    setFoundWords([])
    setScore(0)
    setInput('')
    setDone(false)
    setEndedBy(null)
    setConfirming(false)
    setIdle(false)
    setLastResult(null)
  }, [puzzle.puzzleId])

  // Idle nudge: after a word is found, start a clock; if no new word arrives in time the Done button pulses.
  useEffect(() => {
    setIdle(false)
    if (done || foundWords.length === 0) return undefined
    const t = setTimeout(() => setIdle(true), IDLE_NUDGE_MS)
    return () => clearTimeout(t)
  }, [foundWords.length, done, puzzle.puzzleId])

  const endRound = useCallback((reason) => {
    if (!roundRef.current.end(reason)) return
    setEndedBy(reason)
    setConfirming(false)
    trackEvent('word_prefix_round_end', {
      reason,
      words: foundRef.current.length,
      nudged: nudgedRef.current,
    })
  }, [])

  const handleDone = () => {
    const action = doneAction({ ended: roundRef.current.isEnded(), foundCount: foundRef.current.length })
    if (action === 'ignore') return
    writeDoneSeen()
    setDoneSeen(true)
    if (action === 'confirm') setConfirming(true)
    else endRound('done')
  }

  const keepPlaying = () => {
    setConfirming(false)
    inputRef.current?.focus()
  }

  const handleSubmit = (e) => {
    e?.preventDefault()
    if (roundRef.current.isEnded()) return
    const guess = input.trim().toLowerCase()
    if (!guess) return

    if (!guess.startsWith(prefix)) {
      setLastResult('not-prefix')
    } else if (foundRef.current.includes(guess)) {
      setLastResult('duplicate')
    } else {
      const match = allWords.find(w => w.word === guess)
      if (match) {
        foundRef.current = [...foundRef.current, guess]
        setFoundWords(prev => [...prev, guess])
        setScore(prev => prev + (match.points || 10))
        setLastResult('correct')
      } else {
        setLastResult('wrong')
      }
    }
    setInput('')
    setTimeout(() => setLastResult(null), 1500)
    inputRef.current?.focus()
  }

  const handleTimeUp = useCallback(() => endRound('timer'), [endRound])

  const allFound = allWords.length > 0 && foundWords.length >= allWords.length
  const nudge = shouldNudge({
    ended: done,
    foundCount: foundWords.length,
    totalWords: allWords.length,
    idleMs: idle ? IDLE_NUDGE_MS : 0,
  })
  if (nudge) nudgedRef.current = true
  const helper = done ? '' : helperText({ nudge, allFound, seenBefore: doneSeen })

  // Sort found words by points (highest first)
  const sortedFound = [...foundWords].sort((a, b) => {
    const wa = allWords.find(w => w.word === a)
    const wb = allWords.find(w => w.word === b)
    return (wb?.points || 0) - (wa?.points || 0)
  })

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <PuzzleTimer timerStr={`${Math.floor(timeLimit / 60)}:${String(timeLimit % 60).padStart(2, '0')}`} onTimeUp={handleTimeUp} paused={done} />
        </div>
        <DoneButton onClick={handleDone} disabled={done} nudge={nudge} describedBy="wp-done-helper" />
      </div>
      <p id="wp-done-helper" data-testid="done-helper" className={`text-center text-sm text-white/80 ${helper ? '' : 'sr-only'}`} aria-live="polite">
        {helper}
      </p>

      {confirming && !done && (
        <div
          role="group"
          aria-labelledby="wp-confirm-title"
          data-testid="done-confirm"
          onKeyDown={(e) => { if (e.key === 'Escape') keepPlaying() }}
          className="rounded-xl border-2 border-white/30 bg-white/10 p-4 space-y-3 text-center"
        >
          <p id="wp-confirm-title" className="text-white font-semibold">
            You haven't found any words. End anyway?
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              autoFocus
              onClick={keepPlaying}
              data-testid="keep-playing"
              className="flex-1 min-h-[44px] px-4 rounded-xl font-bold text-white bg-green-500 hover:bg-green-400 border-2 border-yellow-300 ring-4 ring-yellow-300/70 focus:outline-none"
            >
              Keep playing
            </button>
            <button
              type="button"
              onClick={() => endRound('done')}
              data-testid="end-anyway"
              className="flex-1 min-h-[44px] px-4 rounded-xl font-semibold text-white/80 bg-transparent hover:bg-white/10 border-2 border-white/30 focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
            >
              End anyway
            </button>
          </div>
        </div>
      )}

      <div className="text-center space-y-2">
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">
          Find words starting with
        </p>
        <p className="text-5xl font-bold text-yellow-300 tracking-wider">
          {prefix.toUpperCase()}
        </p>
        {puzzle.hint && (
          <p className="text-white/40 text-xs">{puzzle.hint}</p>
        )}
      </div>

      {/* Input */}
      {!done && (
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Type a word starting with "${prefix}"...`}
            className="flex-1 px-4 py-3 bg-white/10 border border-white/20 rounded-xl text-white placeholder-white/30 text-lg focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400"
            autoFocus
            autoComplete="off"
          />
          <button
            type="submit"
            className="px-6 py-3 bg-green-500 hover:bg-green-400 text-white font-bold rounded-xl transition-colors"
          >
            Go
          </button>
        </form>
      )}

      {/* Feedback */}
      <AnimatePresence>
        {lastResult && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`text-center py-2 rounded-xl text-sm font-semibold ${
              lastResult === 'correct' ? 'bg-green-500/20 text-green-300' :
              lastResult === 'duplicate' ? 'bg-yellow-500/20 text-yellow-300' :
              lastResult === 'not-prefix' ? 'bg-orange-500/20 text-orange-300' :
              'bg-red-500/20 text-red-300'
            }`}
          >
            {lastResult === 'correct' && '✓ Nice!'}
            {lastResult === 'duplicate' && 'Already found!'}
            {lastResult === 'not-prefix' && `Must start with "${prefix}"`}
            {lastResult === 'wrong' && 'Not in word list'}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Score bar */}
      <div className="flex justify-between items-center px-1">
        <span className="text-white/60 text-sm">{foundWords.length} words found</span>
        <span className="text-yellow-300 font-bold text-lg">{score} pts</span>
      </div>

      {/* Found words */}
      <div className="flex flex-wrap gap-2">
        {sortedFound.map((word, i) => {
          const match = allWords.find(w => w.word === word)
          return (
            <motion.span
              key={word}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              className="px-3 py-1.5 bg-purple-500/30 border border-purple-400/50 rounded-full text-sm text-purple-200 font-medium"
            >
              {word} <span className="text-purple-400/70 text-xs">+{match?.points || 10}</span>
            </motion.span>
          )
        })}
      </div>

      {/* Done summary */}
      {done && (
        <div className="text-center bg-white/5 rounded-xl p-4 space-y-1">
          <p className="text-white/60 text-sm">{endedBy === 'done' ? 'Round finished' : "Time's up!"}</p>
          <p className="text-2xl font-bold text-white">{foundWords.length} words / {score} points</p>
        </div>
      )}
    </div>
  )
}
