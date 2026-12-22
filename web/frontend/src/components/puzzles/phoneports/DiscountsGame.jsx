// Discounts ("Price Ordering"), the Android game: tap the items from the least to the most expensive final price.
import { useEffect, useRef, useState } from 'react'
import { Tag } from 'lucide-react'
import PuzzleTimer from '../PuzzleTimer'
import { levelOf, money, parseTimerSec } from './levels.js'
import { DISCOUNT_HEARTS, discountScore, discountTimer, generateDiscounts, toggleSelection } from './discountsLogic.js'
import { EndBanner, GameTitle, Hearts, ScorePill, useLater } from './ui.jsx'

const used = new Set()

// Named like the component it replaces, so the renderer registry keeps its name.
export default function DiscountPricePuzzle({ puzzle, onAnswer }) {
  const later = useLater(puzzle?.puzzleId)
  const level = levelOf(puzzle?.difficulty)
  const timer = discountTimer(level)
  const [game, setGame] = useState(() => generateDiscounts(level, Math.random, used))
  const [order, setOrder] = useState([])
  const [hearts, setHearts] = useState(DISCOUNT_HEARTS)
  const [attempts, setAttempts] = useState(0)
  const [flash, setFlash] = useState(null) // 'wrong' briefly after a wrong order
  const [done, setDone] = useState(null) // { won, score }
  const started = useRef(Date.now())

  useEffect(() => {
    setGame(generateDiscounts(level, Math.random, used))
    setOrder([]); setHearts(DISCOUNT_HEARTS); setAttempts(0); setFlash(null); setDone(null)
    started.current = Date.now()
  }, [puzzle?.puzzleId, level])

  const end = (won, score) => {
    setDone({ won, score })
    later(() => onAnswer(won, won ? 'ordered' : 'wrong order'), 1200)
  }

  const tap = (id) => {
    if (done || flash) return
    const next = toggleSelection(order, id)
    setOrder(next)
    if (next.length !== game.items.length) return
    const attempt = attempts + 1
    setAttempts(attempt)
    if (next.every((v, i) => v === game.correctOrder[i])) {
      const timeSpentSec = Math.round((Date.now() - started.current) / 1000)
      end(true, discountScore({ level, timeSpentSec, totalSec: parseTimerSec(timer), attempt }))
    } else {
      const left = hearts - 1
      setHearts(left)
      if (left <= 0) end(false, 0)
      else { setFlash('wrong'); later(() => { setOrder([]); setFlash(null) }, 1200) }
    }
  }

  if (!game) return null
  const byId = Object.fromEntries(game.items.map((it) => [it.id, it]))
  return (
    <div className="space-y-4">
      <PuzzleTimer key={puzzle?.puzzleId} timerStr={timer} onTimeUp={() => !done && end(false, 0)} paused={!!done} />
      <GameTitle icon={Tag} title="Discounts">
        <Hearts left={hearts} total={DISCOUNT_HEARTS} />
        <ScorePill score={done?.score || 0} />
      </GameTitle>
      <p className="text-white text-center font-semibold uppercase tracking-wide text-sm">Tap the items in order from least expensive to most expensive.</p>

      <div className={`grid grid-cols-2 sm:grid-cols-3 gap-3 ${flash ? 'animate-pulse' : ''}`} data-testid="discount-items">
        {game.items.map((it) => {
          const n = order.indexOf(it.id) + 1
          return (
            <button key={it.id} type="button" onClick={() => tap(it.id)} aria-pressed={n > 0}
              className={`relative rounded-2xl p-3 border text-center transition-colors ${n > 0 ? 'bg-purple-500/30 border-purple-300' : 'bg-white/10 border-white/15 hover:bg-white/15'}`}>
              {n > 0 && <span className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full bg-purple-500 text-white text-xs font-bold flex items-center justify-center">{n}</span>}
              {it.discountPercentage != null && (
                <span className="absolute top-1.5 right-1.5 bg-red-500/80 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md leading-tight">{it.discountPercentage}%<br />DISCOUNT</span>
              )}
              <div className="text-3xl mt-3" aria-hidden="true">{it.icon}</div>
              <div className="text-white/70 text-xs">{it.name}</div>
              <div className="text-white text-lg font-bold">${money(it.originalPrice)}</div>
            </button>
          )
        })}
      </div>

      <p className="text-white/60 text-sm text-center">{order.length}/{game.items.length} items selected{attempts > 0 && !done ? ` - attempt ${attempts + 1}` : ''}</p>
      {flash && <EndBanner won={false}><p className="font-semibold">Wrong order. You lost a heart, try again.</p></EndBanner>}
      {done && (
        <EndBanner won={done.won}>
          <p className="font-bold text-lg">{done.won ? `Correct! +${done.score} points` : 'Out of hearts'}</p>
          <ol className="text-sm mt-1 space-y-0.5">
            {game.correctOrder.map((id, i) => {
              const it = byId[id]
              return <li key={id}>{i + 1}. {it.icon} {it.name} ${money(it.finalPrice)}{it.discountPercentage != null ? ` (was $${money(it.originalPrice)}, ${it.discountPercentage}% off)` : ''}</li>
            })}
          </ol>
        </EndBanner>
      )}
    </div>
  )
}
