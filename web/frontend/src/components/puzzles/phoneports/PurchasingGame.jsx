// Purchasing ("Subscription Calculations"), the Android game: "$42 WEEKLY A YEAR, ANNUALLY IS:" and four amounts to pick from.
import { useEffect, useRef, useState } from 'react'
import { CreditCard, Lightbulb } from 'lucide-react'
import PuzzleTimer from '../PuzzleTimer'
import { levelOf, phoneLevel, timerString } from './levels.js'
import { PER_YEAR, frequencyLabel, generatePurchasing, purchasingScore } from './purchasingLogic.js'
import { EndBanner, GameTitle, Hearts, ScorePill, useLater } from './ui.jsx'

const fmt = (n) => n.toLocaleString('en-US')

// Named like the component it replaces, so the renderer registry keeps its name.
export default function SubscriptionPuzzle({ puzzle, onAnswer }) {
  const later = useLater(puzzle?.puzzleId)
  const level = levelOf(puzzle?.difficulty)
  const cfg = phoneLevel(level)
  const [q, setQ] = useState(() => generatePurchasing(level))
  const [picked, setPicked] = useState(null)
  const [done, setDone] = useState(null)
  const [hint, setHint] = useState(false)
  const started = useRef(Date.now())

  useEffect(() => {
    setQ(generatePurchasing(level)); setPicked(null); setDone(null); setHint(false)
    started.current = Date.now()
  }, [puzzle?.puzzleId, level])

  useEffect(() => { // the phone's hint bubble closes by itself after 5 s
    if (!hint) return undefined
    const t = setTimeout(() => setHint(false), 5000)
    return () => clearTimeout(t)
  }, [hint])

  const choose = (opt) => {
    if (done) return
    const correct = opt === q.yearlyTotal
    const score = correct ? purchasingScore({ level, payment: q.payment, timeSpentSec: Math.round((Date.now() - started.current) / 1000) }) : 0
    setPicked(opt)
    setDone({ correct, score })
    later(() => onAnswer(correct, `$${opt}`), 1200)
  }

  return (
    <div className="space-y-4">
      <PuzzleTimer key={puzzle?.puzzleId} timerStr={timerString(cfg.timeLimit)} onTimeUp={() => { if (!done) { setDone({ correct: false, score: 0 }); onAnswer(false, 'timeout') } }} paused={!!done} />
      <GameTitle icon={CreditCard} title="Purchasing">
        <button type="button" onClick={() => setHint((h) => !h)} className="text-yellow-300 hover:text-yellow-200 flex items-center gap-1 text-xs" aria-pressed={hint}><Lightbulb size={14} /> Hint</button>
        <Hearts left={done && !done.correct ? cfg.lives - 1 : cfg.lives} total={cfg.lives} />
        <ScorePill score={done?.score || 0} />
      </GameTitle>
      <p className="text-white/60 text-sm text-center">{cfg.name} - {frequencyLabel(q.frequency)} → Annual - {q.purpose}</p>

      <div className="bg-white/10 rounded-2xl p-5 border border-white/15 text-center space-y-1" data-testid="purchasing-problem">
        <p className="text-white text-4xl font-bold">${fmt(q.payment)}</p>
        <p className="text-white/80 text-lg font-semibold">{q.frequency.toUpperCase()} A YEAR</p>
        <p className="text-white text-lg font-bold">ANNUALLY IS:</p>
      </div>

      {hint && (
        <div className="bg-yellow-500/15 border border-yellow-500/30 rounded-xl p-3 text-sm text-yellow-100">
          <p className="font-semibold mb-1">🔢 Payment Frequency Multipliers</p>
          <div className="grid grid-cols-2 gap-x-4">
            {Object.entries(PER_YEAR).filter(([f]) => f !== 'yearly').map(([f, n]) => (
              <span key={f} className={f === q.frequency ? 'font-bold text-white' : ''}>{frequencyLabel(f)} × {n}</span>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3" role="group" aria-label="Answers">
        {q.options.map((opt) => {
          const tone = done
            ? opt === q.yearlyTotal ? 'bg-green-500/40 border-green-300' : opt === picked ? 'bg-red-500/40 border-red-300' : 'bg-white/5 border-white/10 opacity-60'
            : 'bg-white/10 border-white/20 hover:bg-white/20'
          return (
            <button key={opt} type="button" onClick={() => choose(opt)} disabled={!!done} className={`py-4 rounded-xl border text-white text-xl font-bold ${tone}`}>${fmt(opt)}</button>
          )
        })}
      </div>
      {done && (
        <EndBanner won={done.correct}>
          <p className="font-bold text-lg">{done.correct ? `Correct! +${done.score} points` : `Answer: $${fmt(q.yearlyTotal)}`}</p>
        </EndBanner>
      )}
    </div>
  )
}
