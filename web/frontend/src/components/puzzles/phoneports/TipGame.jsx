// Tip Calculation, the Android game: four bubbles float up, tap the one with the right tip for the bill.
import { useEffect, useRef, useState } from 'react'
import { Receipt } from 'lucide-react'
import PuzzleTimer from '../PuzzleTimer'
import { levelOf, money, phoneLevel, timerString } from './levels.js'
import { generateTip, tipBubbles, tipLabel, tipScore } from './tipLogic.js'
import { EndBanner, GameTitle, Hearts, ScorePill, useLater } from './ui.jsx'

const AREA = 320 // play area height, px
const RISE_SEC = 5 // one bubble crosses the area in 5 s; the four start 1.25 s apart (the phone spaces them a screen apart)

// Named like the component it replaces, so the renderer registry keeps its name.
export default function TipBubblePuzzle({ puzzle, onAnswer }) {
  const later = useLater(puzzle?.puzzleId)
  const level = levelOf(puzzle?.difficulty)
  const cfg = phoneLevel(level)
  const [tip, setTip] = useState(() => generateTip(level))
  const [bubbles, setBubbles] = useState(() => tipBubbles(tip.correctTip, level))
  const [round, setRound] = useState(0) // a new set of bubbles after a wrong tap
  const [hearts, setHearts] = useState(cfg.lives)
  const [attempts, setAttempts] = useState(0)
  const [picked, setPicked] = useState(null) // index tapped this round
  const [done, setDone] = useState(null)
  const shownAt = useRef(Date.now())

  useEffect(() => {
    const t = generateTip(level)
    setTip(t); setBubbles(tipBubbles(t.correctTip, level)); setRound((r) => r + 1)
    setHearts(cfg.lives); setAttempts(0); setPicked(null); setDone(null)
    shownAt.current = Date.now()
  }, [puzzle?.puzzleId, level])

  const end = (won, score, label) => {
    setDone({ won, score })
    later(() => onAnswer(won, label), 1200)
  }

  const tap = (i) => {
    if (done || picked !== null) return
    const b = bubbles[i]
    const attempt = attempts + 1
    setAttempts(attempt)
    setPicked(i)
    if (b.correct) {
      const reactionSec = (Date.now() - shownAt.current) / 1000
      end(true, tipScore({ level, reactionSec, attempt, billAmount: tip.billAmount, tipPercentage: tip.tipPercentage, hearts }), `$${money(b.amount)}`)
      return
    }
    const left = hearts - 1
    setHearts(left)
    if (left <= 0) { end(false, 0, `$${money(b.amount)}`); return }
    later(() => { // the phone shows the miss, then sends up new bubbles for the same bill
      setBubbles(tipBubbles(tip.correctTip, level)); setRound((r) => r + 1); setPicked(null); shownAt.current = Date.now()
    }, 1200)
  }

  const paused = done || picked !== null
  return (
    <div className="space-y-4">
      <PuzzleTimer key={puzzle?.puzzleId} timerStr={timerString(cfg.timeLimit)} onTimeUp={() => !done && end(false, 0, 'timeout')} paused={!!done} />
      <GameTitle icon={Receipt} title="Tap the correct tip">
        <Hearts left={hearts} total={cfg.lives} />
        <ScorePill score={done?.score || 0} />
      </GameTitle>
      <div className="bg-white/10 rounded-2xl p-4 border border-white/15 text-center">
        <div className="flex justify-between text-xs text-white/60"><span>Bill Amount</span><span className="font-bold text-amber-300">{cfg.name.toUpperCase()}</span></div>
        <p className="text-white text-2xl font-bold" data-testid="tip-bill">${money(tip.billAmount)}</p>
        <p className="text-yellow-300 text-lg font-bold">Tip: {tipLabel(tip.tipPercentage)}</p>
      </div>

      <style>{`@keyframes tipRise { from { transform: translateY(${AREA}px) } to { transform: translateY(-110px) } }`}</style>
      <div className="relative overflow-hidden rounded-2xl bg-white/5 border border-white/10" style={{ height: AREA }} data-testid="tip-area">
        <div className="absolute inset-0 grid grid-cols-4 gap-2 px-2">
          {bubbles.map((b, i) => {
            const state = picked === i ? (b.correct ? 'bg-green-500 border-yellow-300' : 'bg-red-500 border-red-300') : 'bg-white/90 border-white/40'
            return (
              <div key={`${round}-${i}`} className="relative">
                <div className="absolute inset-x-0 top-0 flex justify-center"
                  style={{ animation: `tipRise ${RISE_SEC}s linear ${i * (RISE_SEC / 4)}s infinite both`, animationPlayState: paused ? 'paused' : 'running' }}>
                  <button type="button" onClick={() => tap(i)} aria-label={`Tip $${money(b.amount)}`}
                    className={`w-[72px] h-[72px] sm:w-[96px] sm:h-[96px] rounded-full border-2 shadow-lg flex flex-col items-center justify-center text-slate-900 font-bold ${state}`}>
                    <span className="text-xs leading-none">$</span>
                    <span className="text-sm sm:text-base leading-tight">{money(b.amount)}</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <p className="text-white/60 text-sm text-center">Tap the bubble with the correct tip amount!</p>
      {done && (
        <EndBanner won={done.won}>
          <p className="font-bold text-lg">{done.won ? `Correct! +${done.score} points` : `The tip was $${money(tip.correctTip)}`}</p>
        </EndBanner>
      )}
    </div>
  )
}
