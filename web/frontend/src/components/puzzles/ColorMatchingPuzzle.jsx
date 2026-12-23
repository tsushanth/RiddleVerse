import { useState, useEffect, useRef, useCallback } from 'react'
import { Heart } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { formatTime } from './puzzleUtils'
import { useTutorialOpen, activeNow } from '../../utils/tutorialPause.js'
import SymbolShape from './phonequick/SymbolShape.jsx'
import { colorMatchConfig, generateChallenge, isRightAnswer, unifiedScore, FEEDBACK_MS } from './phonequick/colorMatchLogic.js'

/**
 * Color Shape Match (type key `colormatching`): the phone's game. Does the colour WORD name the shape's colour? The ink the
 * word is written in does not count. The countdown stops while an answer's feedback shows (on the phone it kept running, so
 * the highest level could not be finished in time).
 */
export default function ColorMatchingPuzzle({ puzzle, onAnswer }) {
  const level = puzzle?.level ?? puzzle?.difficulty
  const cfg = colorMatchConfig(level)
  const history = useRef([]) // isMatch of each challenge shown so far (keeps long same-answer runs out)
  const nextChallenge = () => {
    const c = generateChallenge(level, Math.random, history.current)
    history.current = [...history.current, c.isMatch]
    return c
  }
  const [challenge, setChallenge] = useState(nextChallenge)
  const [number, setNumber] = useState(1)
  const [lives, setLives] = useState(cfg.lives)
  const [streak, setStreak] = useState(0)
  const [score, setScore] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [feedback, setFeedback] = useState(null) // { ok }
  const [over, setOver] = useState(null)
  const start = useRef(activeNow())
  const helpOpen = useTutorialOpen()

  useEffect(() => {
    history.current = []
    setChallenge(nextChallenge()); setNumber(1); setLives(cfg.lives); setStreak(0); setScore(0); setCorrect(0); setFeedback(null); setOver(null)
    start.current = activeNow()
  }, [puzzle?.puzzleId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!over) return
    const t = setTimeout(() => onAnswer(over === 'won', `${correct}/${cfg.totalChallenges} right, score ${score}`), 900)
    return () => clearTimeout(t)
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (yes) => {
    if (feedback || over) return
    const ok = isRightAnswer(challenge, yes)
    if (ok) {
      const s = streak + 1
      setStreak(s)
      setCorrect((c) => c + 1)
      setScore((v) => v + unifiedScore({ correct: true, timeSpentMs: activeNow() - start.current, level, challengeComplexity: cfg.complexityLevel, streak: s, challengesCompleted: number, puzzleType: 'colorShapeMatching' }))
    } else {
      setStreak(0)
      setLives((l) => Math.max(0, l - 1))
    }
    setFeedback({ ok })
  }

  // After 1.5 seconds of feedback: next challenge, or the end (paused while the how-to-play dialog is open).
  useEffect(() => {
    if (!feedback || helpOpen) return
    const t = setTimeout(() => {
      setFeedback(null)
      if (lives <= 0) return setOver('lost')
      if (number >= cfg.totalChallenges) return setOver('won')
      setNumber((x) => x + 1)
      setChallenge(nextChallenge())
      start.current = activeNow()
    }, FEEDBACK_MS)
    return () => clearTimeout(t)
  }, [feedback, helpOpen, lives, number, cfg.totalChallenges, level])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'n') answer(false)
      if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'y') answer(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const onTimeUp = useCallback(() => setOver((o) => o || 'lost'), [])

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={formatTime(cfg.timeLimit)} onTimeUp={onTimeUp} paused={!!feedback || !!over} />
      <div className="flex items-center justify-between text-white text-sm px-1">
        <span>{Math.min(number, cfg.totalChallenges)}/{cfg.totalChallenges}</span>
        <span className="flex items-center gap-0.5" aria-label={`${lives} lives left`}>
          {Array.from({ length: cfg.lives }, (_, i) => <Heart key={i} size={16} className={i < lives ? 'text-red-400 fill-red-400' : 'text-white/25'} />)}
        </span>
        <span>Score {score}</span>
      </div>
      <p className="text-white text-center font-semibold">Does the text meaning match the shape color?</p>
      <div className="rounded-2xl bg-white/90 p-4 sm:p-6 flex flex-col items-center gap-2 sm:gap-4" data-testid="cm-card">
        <SymbolShape shape={challenge.shapeType} color={challenge.shapeColor} size={96} title={`${challenge.shapeColorName.toLowerCase()} ${challenge.shapeType}`} />
        <p className="text-3xl sm:text-4xl font-black tracking-wide" style={{ color: challenge.ink, WebkitTextStroke: '1px rgba(0,0,0,0.35)' }} data-testid="cm-word">{challenge.word}</p>
        <p className={`h-6 font-semibold ${feedback?.ok ? 'text-green-700' : 'text-red-700'}`} aria-live="polite">
          {feedback ? (feedback.ok ? 'Correct!' : `Wrong! Lives: ${lives}`) : ''}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => answer(false)} disabled={!!feedback || !!over} className="py-3 sm:py-4 rounded-xl bg-red-500 hover:bg-red-600 text-white text-xl font-bold disabled:opacity-60">NO</button>
        <button type="button" onClick={() => answer(true)} disabled={!!feedback || !!over} className="py-3 sm:py-4 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xl font-bold disabled:opacity-60">YES</button>
      </div>
    </div>
  )
}
