// Word Connotations (phone: SwipeWordScreen). Swipe the word card left for negative or right for positive (or use the
// buttons or the arrow keys). Each word is shown once; you see right or wrong, then the next word.
import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { ArrowLeft, ArrowRight, Lightbulb } from 'lucide-react'
import PuzzleTimer from '../PuzzleTimer'
import { PuzzleDataProblem } from '../PuzzleFallback'
import { parseConnotation, deckOf, secondsFor, passes } from './connotationLogic.js'

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const SWIPE_PX = 70

export default function ConnotationPuzzle({ puzzle, onAnswer }) {
  const data = useMemo(() => parseConnotation(puzzle), [puzzle])
  if (!data) return <PuzzleDataProblem puzzleType="connotationwords" puzzle={puzzle} detail="no words to sort" />
  return <ConnotationGame key={puzzle?.puzzleId} data={data} difficulty={puzzle?.difficulty} onAnswer={onAnswer} />
}

function ConnotationGame({ data, difficulty, onAnswer }) {
  const deck = useMemo(() => deckOf(data), [data])
  const [index, setIndex] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [feedback, setFeedback] = useState(null) // { ok, word, positive }
  const [dx, setDx] = useState(0)
  const drag = useRef(null)
  const done = useRef(false)
  const total = deck.length
  const correctRef = useRef(0)
  correctRef.current = correct

  const finish = useCallback((right, timeUp) => {
    if (done.current) return
    done.current = true
    onAnswer(passes(right, total), `${right} of ${total} words sorted right${timeUp ? ' (time up)' : ''}`)
  }, [onAnswer, total])

  const onTimeUp = useCallback(() => finish(correctRef.current, true), [finish])

  const answer = useCallback((saysPositive) => {
    if (feedback || done.current || index >= total) return
    const card = deck[index]
    const ok = card.positive === saysPositive
    const right = correct + (ok ? 1 : 0)
    setCorrect(right)
    setFeedback({ ok, word: card.word, positive: card.positive })
    setDx(0)
    setTimeout(() => {
      setFeedback(null)
      if (index + 1 >= total) finish(right, false)
      else setIndex(index + 1)
    }, 900)
  }, [feedback, index, total, deck, correct, finish])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); answer(false) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); answer(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answer])

  const onPointerDown = (e) => { drag.current = { x: e.clientX }; e.currentTarget.setPointerCapture?.(e.pointerId) }
  const onPointerMove = (e) => { if (drag.current) setDx(e.clientX - drag.current.x) }
  const onPointerUp = () => {
    if (!drag.current) return
    drag.current = null
    if (dx <= -SWIPE_PX) answer(false)
    else if (dx >= SWIPE_PX) answer(true)
    else setDx(0)
  }

  const card = deck[Math.min(index, total - 1)]
  const tilt = Math.max(-12, Math.min(12, dx / 10))

  return (
    <div className="space-y-4" data-testid="connotationwords">
      <PuzzleTimer timerStr={fmt(secondsFor(difficulty))} onTimeUp={onTimeUp} />
      <div className="flex items-center justify-between text-white">
        <h2 className="font-bold uppercase tracking-wide truncate">{data.topic}</h2>
        <span className="text-sm text-white/80 shrink-0">Word {Math.min(index + 1, total)} of {total} - Score {correct}</span>
      </div>
      <p className="text-white/70 text-sm text-center">Swipe the word left if it sounds negative, right if it sounds positive.</p>

      <div className="relative h-40 flex items-center justify-center overflow-hidden">
        <div
          role="group"
          aria-label={`Word: ${card.word}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={`w-full max-w-sm h-32 rounded-2xl flex items-center justify-center px-6 text-center text-2xl sm:text-3xl font-bold select-none touch-none cursor-grab shadow-lg transition-colors ${
            feedback ? (feedback.ok ? 'bg-green-600 text-white' : 'bg-red-600 text-white') : 'bg-[#4D4036] text-white'
          }`}
          style={{ transform: `translateX(${dx}px) rotate(${tilt}deg)`, transition: drag.current ? 'none' : 'transform 0.2s' }}
        >
          {card.word}
        </div>
      </div>

      <p role="status" aria-live="polite" className="min-h-[24px] text-center text-sm font-semibold text-white">
        {feedback ? `${feedback.ok ? 'Right' : 'Wrong'}: "${feedback.word}" is ${feedback.positive ? 'positive' : 'negative'}` : ''}
      </p>

      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => answer(false)} disabled={!!feedback}
          className="min-h-[56px] rounded-xl bg-red-500/80 hover:bg-red-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2">
          <ArrowLeft size={20} aria-hidden="true" /> Negative
        </button>
        <button type="button" onClick={() => answer(true)} disabled={!!feedback}
          className="min-h-[56px] rounded-xl bg-green-500/80 hover:bg-green-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2">
          Positive <ArrowRight size={20} aria-hidden="true" />
        </button>
      </div>

      {data.hint && (
        <p className="text-white/70 text-sm italic text-center flex items-center justify-center gap-1">
          <Lightbulb size={14} aria-hidden="true" /> {data.hint}
        </p>
      )}
    </div>
  )
}
