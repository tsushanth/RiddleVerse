import { useState, useEffect, useMemo, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import PuzzleTimer from './PuzzleTimer'
import {
  authoredMap, buildValidWords, computeTargets, DEFAULT_TARGETS, earlyFinishMessage, finishRound, judgeWord, loadLetterSetDictionary, MIN_WORD, wordPoints,
} from './letterSetLogic'

// Feedback shown after Submit (the dictionary decides what counts; see letterSetLogic.js).
const FEEDBACK = {
  correct: { text: '✓ Found it!', tone: 'good' },
  duplicate: { text: 'Already found!', tone: 'warn' },
  short: { text: `Too short (${MIN_WORD}+ letters)`, tone: 'warn' },
  letters: { text: "Uses a letter you don't have", tone: 'bad' },
  notword: { text: 'Not a valid word', tone: 'bad' },
  loading: { text: 'Loading the dictionary, try again in a moment', tone: 'warn' },
}

export default function LetterSetPuzzle({ puzzle, onAnswer }) {
  // Parse question JSON — handle multiple levels of nesting
  let qData = {}
  try {
    let raw = puzzle.question
    for (let i = 0; i < 3; i++) {
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw) } catch { break }
      }
      if (raw?.letterSet || raw?.letters || raw?.allWords) { qData = raw; break }
      if (raw?.question) { raw = raw.question; continue }
      qData = raw || {}
      break
    }
  } catch { qData = {} }

  let aData = {}
  try {
    let raw = puzzle.answer
    for (let i = 0; i < 3; i++) {
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw) } catch { break }
      }
      if (raw?.allWords || raw?.targets) { aData = raw; break }
      if (raw?.answer) { raw = raw.answer; continue }
      aData = raw || {}
      break
    }
  } catch { aData = {} }

  const letters = qData.letters || (qData.letterSet || '').split('')
  const letterSet = qData.letterSet || letters.join('')

  // Authored list (question data or answer data): supplies points, no longer decides what is a word.
  const authored = useMemo(() => {
    const q = authoredMap(qData.allWords)
    return q.size > 0 ? q : authoredMap(aData.allWords)
  }, [puzzle.puzzleId, puzzle.question, puzzle.answer]) // eslint-disable-line react-hooks/exhaustive-deps

  // Dictionary is fetched lazily, only when Letter Set mounts. If it cannot load, the authored list still works.
  const [dictionary, setDictionary] = useState(null)
  const [dictState, setDictState] = useState('loading') // loading | ready | failed
  useEffect(() => {
    let live = true
    loadLetterSetDictionary()
      .then((d) => { if (live) { setDictionary(d); setDictState('ready') } })
      .catch(() => { if (live) setDictState('failed') })
    return () => { live = false }
  }, [])

  const validWords = useMemo(
    () => buildValidWords({ letters, authored, dictionary }),
    [letters.join(''), authored, dictionary] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const authoredTotal = authored.size || aData.totalWords || 0
  const totalWords = dictionary ? validWords.size : (aData.totalWords || authored.size)
  const targets = useMemo(
    () => (dictionary
      ? computeTargets({ authoredTargets: aData.targets, authoredTotal, total: validWords.size })
      : (aData.targets || { ...DEFAULT_TARGETS })),
    [dictionary, validWords] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const [input, setInput] = useState([])
  const [foundWords, setFoundWords] = useState([])
  const [score, setScore] = useState(0)
  const [lastResult, setLastResult] = useState(null)
  const [done, setDone] = useState(false)
  const [confirmFinish, setConfirmFinish] = useState(false)
  const finishedRef = useRef(false) // set by the first finish (timer or button); later finishes do nothing

  useEffect(() => {
    setInput([])
    setFoundWords([])
    setScore(0)
    setDone(false)
    setConfirmFinish(false)
    finishedRef.current = false
    setLastResult(null)
  }, [puzzle.puzzleId])

  const handleLetterTap = (letter, idx) => {
    // Only allow each letter position once
    if (input.find(i => i.idx === idx)) {
      // Deselect
      setInput(prev => prev.filter(i => i.idx !== idx))
    } else {
      setInput(prev => [...prev, { letter, idx }])
    }
  }

  const handleSubmit = () => {
    const word = input.map(i => i.letter).join('').toUpperCase()
    if (word.length === 0) return

    const verdict = judgeWord(
      word,
      { letters, authored, dictionary, loading: dictState === 'loading' },
      foundWords
    )
    if (verdict.ok) {
      setFoundWords(prev => [...prev, verdict.word])
      setScore(prev => prev + verdict.points)
      setLastResult('correct')
    } else {
      setLastResult(verdict.reason)
    }
    setInput([])
    setTimeout(() => setLastResult(null), 1200)
  }

  const handleClear = () => setInput([])

  // The timer running out and Finish Early end the round the same way (same scoring, same result screen).
  const endRound = () => {
    if (!finishRound(finishedRef, foundWords, onAnswer)) return
    setDone(true)
    setConfirmFinish(false)
    setInput([])
  }
  const handleTimeUp = endRound

  // Medal progress
  const medal = foundWords.length >= targets.gold ? 'gold' :
    foundWords.length >= targets.silver ? 'silver' :
    foundWords.length >= targets.bronze ? 'bronze' : 'none'

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <PuzzleTimer timerStr={puzzle.timer || '2:00'} onTimeUp={handleTimeUp} paused={done} />
        </div>
        {!done && !confirmFinish && (
          <button
            onClick={() => setConfirmFinish(true)}
            className="px-3 py-2 min-h-[40px] bg-white/10 border border-white/20 text-white/90 rounded-lg text-sm font-semibold hover:bg-white/20 whitespace-nowrap"
            data-testid="letterset-finish"
          >
            Finish Early
          </button>
        )}
      </div>

      {/* Finish Early? confirmation (same wording as the Android game) */}
      {confirmFinish && !done && (
        <div
          className="rounded-xl p-4 bg-white/5 border border-white/15 space-y-2 text-center"
          role="dialog"
          aria-label="Finish Early?"
          data-testid="letterset-finish-confirm"
        >
          <p className="text-white font-bold">Finish Early?</p>
          <p className="text-white/80 text-sm">You've found {foundWords.length} words so far!</p>
          <p className="text-white/70 text-sm">{earlyFinishMessage(foundWords.length, targets)}</p>
          <div className="flex justify-center gap-3 pt-1">
            <button
              onClick={() => setConfirmFinish(false)}
              className="px-4 py-2 bg-white/10 text-white/90 rounded-lg text-sm"
            >
              Keep Playing
            </button>
            <button
              onClick={endRound}
              className="px-4 py-2 bg-green-500 text-white font-bold rounded-lg text-sm"
              data-testid="letterset-finish-yes"
            >
              Yes, Finish
            </button>
          </div>
        </div>
      )}

      <div className="text-center space-y-2">
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">
          Form words using these letters
        </p>
      </div>

      {/* Letter tiles */}
      <div className="flex justify-center gap-3">
        {letters.map((letter, idx) => {
          const isUsed = input.find(i => i.idx === idx)
          return (
            <motion.button
              key={idx}
              whileTap={{ scale: 0.9 }}
              onClick={() => !done && handleLetterTap(letter, idx)}
              className={`w-14 h-14 rounded-xl text-2xl font-bold transition-all border-2 ${
                isUsed
                  ? 'bg-green-500 border-green-300 text-white shadow-lg shadow-green-500/40 scale-110'
                  : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
              }`}
            >
              {letter}
            </motion.button>
          )
        })}
      </div>

      {/* Current word being formed */}
      <div className="flex justify-center items-center gap-2 min-h-[48px]">
        <div className="px-6 py-2 bg-white/5 border border-white/10 rounded-xl min-w-[120px] text-center">
          <span className="text-2xl font-bold text-yellow-300 tracking-widest">
            {input.map(i => i.letter).join('') || '...'}
          </span>
        </div>
        {input.length > 0 && !done && (
          <>
            <button onClick={handleClear} className="px-3 py-2 bg-red-500/20 text-red-300 rounded-lg text-sm">
              Clear
            </button>
            <button onClick={handleSubmit} className="px-4 py-2 bg-green-500 text-white font-bold rounded-lg">
              Submit
            </button>
          </>
        )}
      </div>

      {/* Feedback */}
      <AnimatePresence>
        {lastResult && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`text-center py-2 rounded-xl text-sm font-semibold ${
              FEEDBACK[lastResult]?.tone === 'good' ? 'bg-green-500/20 text-green-300' :
              FEEDBACK[lastResult]?.tone === 'warn' ? 'bg-yellow-500/20 text-yellow-300' :
              'bg-red-500/20 text-red-300'
            }`}
            role="status"
            data-testid="letterset-feedback"
          >
            {FEEDBACK[lastResult]?.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Progress */}
      <div className="flex justify-between items-center px-2">
        <div className="flex gap-3 text-sm">
          <span className={foundWords.length >= targets.bronze ? 'text-amber-600' : 'text-white/30'}>🥉 {targets.bronze}</span>
          <span className={foundWords.length >= targets.silver ? 'text-gray-300' : 'text-white/30'}>🥈 {targets.silver}</span>
          <span className={foundWords.length >= targets.gold ? 'text-yellow-400' : 'text-white/30'}>🥇 {targets.gold}</span>
        </div>
        <span className="text-yellow-300 font-bold">{score} pts</span>
      </div>

      {/* Found words */}
      <div className="flex flex-wrap gap-2">
        {foundWords.map((word) => {
          const pts = validWords.get(word) ?? wordPoints(word)
          return (
            <motion.span
              key={word}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              className="px-3 py-1.5 bg-purple-500/30 border border-purple-400/50 rounded-full text-sm text-purple-200 font-medium"
            >
              {word} <span className="text-purple-400/70 text-xs">+{pts}</span>
            </motion.span>
          )
        })}
      </div>

      <p className="text-center text-white/30 text-xs">{foundWords.length} / {totalWords} words found</p>
    </div>
  )
}
