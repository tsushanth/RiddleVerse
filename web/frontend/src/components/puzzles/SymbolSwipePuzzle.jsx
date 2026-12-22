import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import { Heart, ArrowLeft, ArrowRight } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { formatTime } from './puzzleUtils'
import { useTutorialOpen } from '../../utils/tutorialPause.js'
import SymbolShape from './phonequick/SymbolShape.jsx'
import { newSwipeGame, swipe, swipeConfig } from './phonequick/symbolSwipeLogic.js'

/**
 * Symbol Swipe (type key `symbolswipe`): the phone's game. Swipe each symbol toward its side. On the web a swipe is a drag of
 * the card (mouse or touch), the left/right arrow keys, or the two side buttons.
 */
export default function SymbolSwipePuzzle({ puzzle, onAnswer }) {
  const level = puzzle?.level ?? puzzle?.difficulty
  const cfg = swipeConfig(level)
  const [game, setGame] = useState(() => newSwipeGame(level))
  const gameRef = useRef(game)
  const [started, setStarted] = useState(false)
  const [feedback, setFeedback] = useState(null) // { ok, text }
  const [dx, setDx] = useState(0)
  const drag = useRef(null)
  const reported = useRef(false)
  const helpOpen = useTutorialOpen()

  useEffect(() => { const g = newSwipeGame(level); gameRef.current = g; setGame(g); setStarted(false); setFeedback(null); reported.current = false }, [puzzle?.puzzleId]) // eslint-disable-line react-hooks/exhaustive-deps

  const finish = useCallback((win, g) => {
    if (reported.current) return
    reported.current = true
    setTimeout(() => onAnswer(win, `${g.correct}/${g.sequence.length} symbols, score ${g.score}`), 900)
  }, [onAnswer])

  const act = useCallback((direction) => {
    if (!started || helpOpen) return
    const { state, ok, points } = swipe(gameRef.current, direction)
    if (ok === null) return
    gameRef.current = state
    setGame(state)
    setFeedback(ok
      ? { ok, text: state.multiplier > 1 ? `Perfect! +${points} (x${state.multiplier})` : `Correct! +${points}` }
      : { ok, text: `Wrong direction! Lives: ${state.lives}` })
    if (state.over) finish(state.over === 'won', state)
  }, [started, helpOpen, finish])

  useEffect(() => {
    if (!feedback) return
    const t = setTimeout(() => setFeedback(null), 600)
    return () => clearTimeout(t)
  }, [feedback])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); act('left') }
      if (e.key === 'ArrowRight') { e.preventDefault(); act('right') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [act])

  const onTimeUp = useCallback(() => {
    const g = gameRef.current
    if (g.over) return
    const s = { ...g, over: 'lost' }
    gameRef.current = s
    setGame(s)
    finish(false, s)
  }, [finish])

  const onDown = (e) => { if (!started || game.over) return; drag.current = { x: e.clientX }; e.currentTarget.setPointerCapture?.(e.pointerId) }
  const onMove = (e) => { if (drag.current) setDx(Math.max(-160, Math.min(160, e.clientX - drag.current.x))) }
  const onUp = () => {
    if (!drag.current) return
    const d = dx
    drag.current = null
    setDx(0)
    if (Math.abs(d) >= 70) act(d > 0 ? 'right' : 'left')
  }

  const current = game.sequence[game.index]
  const sym = current === game.left.id ? game.left : game.right
  const done = !!game.over

  return (
    <div className="space-y-3 select-none">
      <PuzzleTimer timerStr={formatTime(cfg.totalTime)} onTimeUp={onTimeUp} paused={!started || done} />
      <div className="flex items-center justify-between text-white text-sm px-1">
        <span>{Math.min(game.index, game.sequence.length)}/{game.sequence.length}</span>
        <span className="flex items-center gap-0.5" aria-label={`${game.lives} lives left`}>
          {Array.from({ length: cfg.lives }, (_, i) => <Heart key={i} size={16} className={i < game.lives ? 'text-red-400 fill-red-400' : 'text-white/25'} />)}
        </span>
        <span>Score {game.score}{game.multiplier > 1 ? ` · x${game.multiplier}` : ''}</span>
      </div>

      {!started ? (
        <div className="rounded-2xl bg-white/10 p-5 text-center space-y-4">
          <p className="text-white font-bold text-lg">🔄 Symbol Swipe</p>
          <div className="flex items-center justify-center gap-8">
            <div className="flex flex-col items-center gap-1 text-white"><SymbolShape shape={game.left.id} color={game.left.color} size={64} title={game.left.name} /><span className="text-sm">← Swipe left</span></div>
            <div className="flex flex-col items-center gap-1 text-white"><SymbolShape shape={game.right.id} color={game.right.color} size={64} title={game.right.name} /><span className="text-sm">Swipe right →</span></div>
          </div>
          <p className="text-white/70 text-sm">{cfg.symbolCount} symbols. Swipe each one toward its side: drag it, or use the arrow keys or the side buttons.</p>
          <button type="button" onClick={() => setStarted(true)} className="w-full bg-purple-500 hover:bg-purple-600 text-white font-semibold py-3 rounded-xl">Start</button>
        </div>
      ) : (
        <div className="rounded-2xl bg-white/90 p-3">
          <div className="flex items-center justify-between gap-2">
            <button type="button" aria-label={`Swipe left (${game.left.name})`} onClick={() => act('left')} disabled={done}
              className="flex flex-col items-center gap-1 rounded-xl border-2 border-gray-300 p-2 hover:bg-gray-100">
              <SymbolShape shape={game.left.id} color={game.left.color} size={44} /><ArrowLeft size={18} className="text-gray-700" />
            </button>
            <div className="flex-1 flex items-center justify-center h-56 sm:h-64 touch-none"
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-testid="swipe-field">
              {!done && (
                <motion.div key={game.index} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1, x: dx, rotate: dx / 12 }} transition={{ duration: 0.15 }}
                  className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl bg-white shadow-lg flex items-center justify-center cursor-grab" data-testid="swipe-card" data-symbol={sym.name}>
                  <SymbolShape shape={sym.id} color={sym.color} size={96} title={sym.name} />
                </motion.div>
              )}
              {done && <p className={`text-xl font-bold ${game.over === 'won' ? 'text-green-700' : 'text-red-700'}`}>{game.over === 'won' ? 'All symbols swiped!' : 'Game over'}</p>}
            </div>
            <button type="button" aria-label={`Swipe right (${game.right.name})`} onClick={() => act('right')} disabled={done}
              className="flex flex-col items-center gap-1 rounded-xl border-2 border-gray-300 p-2 hover:bg-gray-100">
              <SymbolShape shape={game.right.id} color={game.right.color} size={44} /><ArrowRight size={18} className="text-gray-700" />
            </button>
          </div>
          <p className={`h-6 text-center font-semibold ${feedback?.ok ? 'text-green-700' : 'text-pink-700'}`} aria-live="polite">{feedback?.text || ''}</p>
        </div>
      )}
    </div>
  )
}
