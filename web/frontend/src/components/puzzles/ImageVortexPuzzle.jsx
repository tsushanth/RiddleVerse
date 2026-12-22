import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import { Heart } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { formatTime } from './puzzleUtils'
import { useTutorialOpen, activeNow } from '../../utils/tutorialPause.js'
import { useTabTitle } from './phonememory/useTabTitle.js'
import {
  VORTEX_LEVELS, HEARTS, ADDING_MS, FEEDBACK_MS, vortexLevelOf, initialImages, addNewImages, tapImage, levelScore, layoutPositions,
} from './phonememory/imageVortexLogic.js'

/**
 * Image Vortex (type key `imagevortex`): the phone's "Identify New Images" game. Everything is generated in the browser from
 * the chosen level (imageVortexLogic.js), like the phone; no server data is used.
 */
export default function ImageVortexPuzzle({ puzzle, onAnswer }) {
  const level = vortexLevelOf(puzzle?.level ?? puzzle?.difficulty)
  const cfg = VORTEX_LEVELS[level]
  const seed = useMemo(() => 1 + Math.floor(Math.random() * 100000), [puzzle?.puzzleId])

  const [images, setImages] = useState(() => initialImages(cfg.startingImages))
  const [round, setRound] = useState(1)
  const [phase, setPhase] = useState('answering') // studying | adding | answering | feedback | over
  const [left, setLeft] = useState(cfg.responseSeconds) // study or answer seconds left
  const [selected, setSelected] = useState([])
  const [feedback, setFeedback] = useState(null) // { ok, message }
  const [hearts, setHearts] = useState(HEARTS)
  const [score, setScore] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [attempts, setAttempts] = useState(0)
  const [streak, setStreak] = useState(0)
  const [bestStreak, setBestStreak] = useState(0)
  const [result, setResult] = useState(null) // { win, message }
  const answerStart = useRef(activeNow())
  const helpOpen = useTutorialOpen()
  useTabTitle('Image Vortex')

  useEffect(() => {
    setImages(initialImages(cfg.startingImages)); setRound(1); setPhase('answering'); setLeft(cfg.responseSeconds); setSelected([])
    setFeedback(null); setHearts(HEARTS); setScore(0); setCorrect(0); setAttempts(0); setStreak(0); setBestStreak(0); setResult(null)
    answerStart.current = activeNow()
  }, [puzzle?.puzzleId, level])

  const end = useCallback((win, message) => {
    setPhase('over')
    setResult({ win, message })
  }, [])

  useEffect(() => {
    if (!result) return
    const t = setTimeout(() => onAnswer(result.win, `${correct}/${cfg.sequenceLength} levels, score ${score}`), 1500)
    return () => clearTimeout(t)
  }, [result]) // eslint-disable-line react-hooks/exhaustive-deps

  const levelResult = useCallback((ok, message, reactionMs) => {
    setAttempts((n) => n + 1)
    setFeedback({ ok, message })
    setPhase('feedback')
    if (ok) {
      const s = streak + 1
      setStreak(s)
      setBestStreak((b) => Math.max(b, s))
      setCorrect((c) => c + 1)
      setScore((v) => v + levelScore({ reactionMs, responseSeconds: cfg.responseSeconds, basePoints: cfg.basePoints, imageCount: images.length, streak: s }))
    } else {
      setStreak(0)
      setHearts((h) => Math.max(0, h - 1))
    }
  }, [streak, cfg, images.length])

  // Study and answer countdowns (tenths of a second, like the phone). Paused while the how-to-play dialog is open.
  useEffect(() => {
    if ((phase !== 'studying' && phase !== 'answering') || helpOpen) return
    const t = setInterval(() => setLeft((v) => Math.max(0, +(v - 0.1).toFixed(1))), 100)
    return () => clearInterval(t)
  }, [phase, helpOpen])

  useEffect(() => {
    if (left > 0) return
    if (phase === 'studying') {
      setImages((list) => addNewImages(list, cfg.imagesAddedPerLevel))
      setPhase('adding')
    }
    else if (phase === 'answering') levelResult(false, "Time's up! Try to be faster.", activeNow() - answerStart.current)
  }, [left, phase, levelResult, cfg])

  // New pictures pop in, then answering starts.
  useEffect(() => {
    if (phase !== 'adding' || helpOpen) return
    const t = setTimeout(() => {
      setPhase('answering'); setLeft(cfg.responseSeconds); answerStart.current = activeNow()
    }, ADDING_MS)
    return () => clearTimeout(t)
  }, [phase, helpOpen, cfg])

  // After the feedback: retry the level, go to the next one, or end the game.
  useEffect(() => {
    if (phase !== 'feedback' || helpOpen) return
    const t = setTimeout(() => {
      setFeedback(null)
      setSelected([])
      if (!feedback?.ok && hearts <= 0) return end(false, 'No more hearts!')
      if (!feedback?.ok) {
        // Retry. Level 1 has nothing to study: straight back to answering (phone behaviour).
        if (round === 1) { setPhase('answering'); setLeft(cfg.responseSeconds); answerStart.current = activeNow() }
        else { setPhase('studying'); setLeft(cfg.studySeconds) }
        return
      }
      if (round >= cfg.sequenceLength) return end(true, 'Congratulations!')
      setRound((r) => r + 1)
      setImages((list) => list.map((i) => ({ ...i, isNew: false })))
      setPhase('studying'); setLeft(cfg.studySeconds)
    }, FEEDBACK_MS)
    return () => clearTimeout(t)
  }, [phase, helpOpen, feedback, hearts, round, cfg, end])

  const onTap = (id) => {
    if (phase !== 'answering') return
    const { selected: next, result: r } = tapImage(images, selected, id)
    setSelected(next)
    if (r === 'cleared') levelResult(true, 'Perfect! You found all the new images!', activeNow() - answerStart.current)
    else if (r === 'wrong') levelResult(false, "Oops! That wasn't a new image.", activeNow() - answerStart.current)
  }

  const onTimeUp = useCallback(() => { if (phase !== 'over') end(false, "Time's up!") }, [phase, end])

  const boardRef = useRef(null)
  const [aspect, setAspect] = useState(1.4)
  useEffect(() => {
    const el = boardRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (el.clientHeight) setAspect(el.clientWidth / el.clientHeight) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const positions = useMemo(() => layoutPositions(images, seed, aspect), [images, seed, aspect])
  const newCount = images.filter((i) => i.isNew).length
  const emojiPx = images.length <= 12 ? 52 : images.length <= 24 ? 42 : images.length <= 36 ? 34 : 28

  let title = ''
  let subtitle = ''
  if (phase === 'studying') { title = '📖 Study Phase'; subtitle = 'Memorize the existing images' }
  else if (phase === 'adding') { title = '➕ Adding Images'; subtitle = `Watch for the NEW image${cfg.imagesAddedPerLevel > 1 ? 's' : ''}!` }
  else if (phase === 'answering' && round === 1) { title = '🎯 Level 1'; subtitle = 'Tap the image to start!' }
  else if (phase === 'answering') { title = '🎯 Find the NEW Images!'; subtitle = `Tap the ${newCount} image${newCount > 1 ? 's' : ''} that just appeared` }
  else if (phase === 'feedback') { title = feedback?.ok ? '✅ Correct!' : '❌ Missed'; subtitle = feedback?.message || '' }
  else if (phase === 'over') { title = result?.win ? '🏆 Congratulations!' : 'Game over'; subtitle = result?.message || '' }

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={formatTime(cfg.gameSeconds)} onTimeUp={onTimeUp} paused={phase === 'over'} />

      <div className="flex items-center justify-between text-white text-sm px-1">
        <span>Level {round} / {cfg.sequenceLength}</span>
        <span className="flex items-center gap-0.5" aria-label={`${hearts} hearts left`}>
          {Array.from({ length: HEARTS }, (_, i) => (
            <Heart key={i} size={16} className={i < hearts ? 'text-red-400 fill-red-400' : 'text-white/25'} />
          ))}
        </span>
        <span>Score {score}</span>
      </div>

      <div className="rounded-xl bg-white/10 px-4 py-2 text-center" aria-live="polite">
        <p className="text-white font-bold">{title}</p>
        <p className="text-white/70 text-sm">{subtitle}</p>
        {(phase === 'studying' || phase === 'answering') && (
          <p className={`font-mono font-bold ${phase === 'answering' && left <= 2 ? 'text-red-400' : 'text-cyan-300'}`}>{Math.ceil(left)}s</p>
        )}
        {phase === 'answering' && selected.length > 0 && <p className="text-blue-300 text-sm">Selected: {selected.length} / {newCount}</p>}
      </div>

      <div ref={boardRef} className="relative w-full rounded-2xl bg-white/90 overflow-hidden h-[max(220px,min(380px,calc(100dvh-575px)))] sm:h-[max(240px,min(380px,calc(100dvh-460px)))]" data-testid="iv-board">
        {images.map((img) => {
          const pos = positions[img.id]
          const isSel = selected.includes(img.id)
          const faded = phase === 'studying' && img.isNew
          const scale = phase === 'adding' && img.isNew ? 1.3 : isSel ? 1.2 : img.isNew && cfg.visualHints && phase !== 'studying' ? 1.1 : 1
          const showMark = isSel && phase === 'feedback'
          return (
            <motion.button
              key={img.id}
              type="button"
              aria-label={`Picture ${img.emoji}`}
              disabled={phase !== 'answering'}
              onClick={() => onTap(img.id)}
              initial={img.isNew ? { scale: 0 } : false}
              animate={{ scale, opacity: faded ? 0.3 : 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 15 }}
              className={`absolute flex items-center justify-center rounded-full ${isSel ? 'ring-4 ring-blue-500' : ''} ${phase === 'answering' ? 'cursor-pointer' : 'cursor-default'}`}
              style={{ left: `${pos.x}%`, top: `${pos.y}%`, width: emojiPx + 12, height: emojiPx + 12, marginLeft: -(emojiPx + 12) / 2, marginTop: -(emojiPx + 12) / 2, fontSize: emojiPx * 0.78 }}
            >
              <span aria-hidden="true">{img.emoji}</span>
              {showMark && (
                <span className={`absolute inset-0 rounded-full flex items-center justify-center text-xl ${feedback?.ok ? 'bg-green-500/80' : 'bg-red-500/80'}`}>
                  {feedback?.ok ? '✅' : '❌'}
                </span>
              )}
            </motion.button>
          )
        })}
      </div>

      <div className="flex justify-between text-sm text-white/70 px-1">
        <span>Correct: {correct}/{attempts}</span>
        {bestStreak > 1 && <span>🔥 Best streak: {bestStreak}</span>}
      </div>
    </div>
  )
}
