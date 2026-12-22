import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import PuzzleTimer from './PuzzleTimer'
import { formatTime } from './puzzleUtils'
import { useTutorialOpen, activeNow } from '../../utils/tutorialPause.js'
import { generatePinball, simulate, entrySpot, edgeSpots, pinballConfig, pinballScore, SLASH } from './phonequick/pinballLogic.js'

const ARROW = { DOWN: '↓', UP: '↑', LEFT: '←', RIGHT: '→' }

/**
 * Pinball Physics (type key `pinballdeflector`): the phone's game, generated in the browser. Memorise the deflectors, then
 * tap the edge spot where the ball leaves the board.
 */
export default function PinballDeflectorPuzzle({ puzzle, onAnswer }) {
  const level = puzzle?.level ?? puzzle?.difficulty
  const cfg = pinballConfig(level)
  const board = useMemo(() => generatePinball(level), [puzzle?.puzzleId]) // eslint-disable-line react-hooks/exhaustive-deps
  const { path, exit } = useMemo(() => simulate(board), [board])
  const entry = entrySpot(board)
  const [phase, setPhase] = useState('memorize') // memorize | guess | result
  const [left, setLeft] = useState(Math.round(board.memoryMs / 1000))
  const [picked, setPicked] = useState(null)
  const [shown, setShown] = useState(0) // path cells drawn in the result
  const [score, setScore] = useState(0)
  const times = useRef({ memoStart: activeNow(), guessStart: 0 })
  const helpOpen = useTutorialOpen()

  useEffect(() => {
    setPhase('memorize'); setLeft(Math.round(board.memoryMs / 1000)); setPicked(null); setShown(0); setScore(0)
    times.current = { memoStart: activeNow(), guessStart: 0 }
  }, [board])

  // Memorise countdown (paused while the how-to-play dialog is open), then the deflectors hide.
  useEffect(() => {
    if (phase !== 'memorize' || helpOpen) return
    const t = setTimeout(() => {
      if (left <= 1) { setPhase('guess'); times.current.guessStart = activeNow() } else setLeft(left - 1)
    }, 1000)
    return () => clearTimeout(t)
  }, [phase, left, helpOpen])

  // Result: the ball's path is drawn over 1.5 seconds, then the page shows the result 2 seconds later (phone timing).
  useEffect(() => {
    if (phase !== 'result') return
    if (shown < path.length) {
      const t = setTimeout(() => setShown((n) => n + 1), Math.max(40, Math.floor(1500 / path.length)))
      return () => clearTimeout(t)
    }
    const right = !!picked && !!exit && picked.row === exit.row && picked.col === exit.col
    const t = setTimeout(() => onAnswer(right, picked ? `${right ? 'Right exit' : 'Wrong exit'}, score ${score}` : 'timeout'), 2000)
    return () => clearTimeout(t)
  }, [phase, shown, path.length, picked, exit, score, onAnswer])

  const choose = (spot) => {
    if (phase !== 'guess') return
    const right = !!exit && spot.row === exit.row && spot.col === exit.col
    if (right) {
      setScore(pinballScore({
        correct: true, memoryMs: times.current.guessStart - times.current.memoStart, guessMs: activeNow() - times.current.guessStart,
        attempt: 1, size: board.size, deflectorCount: board.deflectors.length, level, streak: 0, memoryAllowedMs: board.memoryMs,
      }))
    }
    setPicked(spot)
    setPhase('result')
  }

  const onTimeUp = useCallback(() => { setPhase((p) => (p === 'result' ? p : 'result')) }, [])

  const n = board.size
  const span = n + 2 // one ring of edge spots around the board
  const deflectorAt = new Map(board.deflectors.map((d) => [`${d.row},${d.col}`, d.type]))
  const drawn = new Set(path.slice(0, shown).map((p) => `${p.row},${p.col}`))
  const same = (a, b) => !!a && !!b && a.row === b.row && a.col === b.col
  const spots = edgeSpots(n)
  const isSpot = (r, c) => spots.some((s) => s.row === r && s.col === c)

  const status = phase === 'memorize'
    ? `Memorize deflector positions: ${left}s`
    : phase === 'guess' ? 'Select where the ball will end up'
      : same(picked, exit) ? 'Correct! 🎉' : 'Incorrect ❌'

  const cells = []
  for (let r = -1; r <= n; r++) {
    for (let c = -1; c <= n; c++) {
      const key = `${r},${c}`
      const inside = r >= 0 && c >= 0 && r < n && c < n
      if (inside) {
        const t = deflectorAt.get(key)
        const showDeflector = t && phase !== 'guess'
        const onPath = phase === 'result' && drawn.has(key)
        const isStart = same({ row: r, col: c }, board.start)
        cells.push(
          <div key={key} className={`relative flex items-center justify-center border border-slate-400/60 ${onPath ? 'bg-yellow-200' : 'bg-slate-50'}`} data-cell={key}>
            {showDeflector && (
              <svg viewBox="0 0 10 10" className="absolute inset-[12%]" aria-label={t === SLASH ? 'deflector /' : 'deflector \\'}>
                <line x1={t === SLASH ? 1 : 1} y1={t === SLASH ? 9 : 1} x2={9} y2={t === SLASH ? 1 : 9} stroke="#334155" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            )}
            {phase !== 'memorize' && isStart && !onPath && <span className="w-1/3 h-1/3 rounded-full bg-slate-700/70" aria-hidden="true" />}
          </div>,
        )
      } else if (isSpot(r, c)) {
        const spot = { row: r, col: c }
        const isEntry = same(spot, entry)
        const isExit = phase === 'result' && same(spot, exit)
        const isPicked = same(spot, picked)
        const tone = isExit ? 'bg-green-500 text-white' : isPicked && phase === 'result' ? 'bg-red-500 text-white' : isEntry && phase !== 'memorize' ? 'bg-blue-600 text-white' : 'bg-white/70 text-slate-500'
        cells.push(
          <button key={key} type="button" disabled={phase !== 'guess' || isEntry} onClick={() => choose(spot)} data-spot={key}
            aria-label={isEntry ? `Ball enters here, going ${board.direction.toLowerCase()}` : `Exit row ${r + 1}, column ${c + 1}`}
            className={`m-auto w-[70%] h-[70%] rounded-full flex items-center justify-center text-xs font-bold ${tone} ${phase === 'guess' && !isEntry ? 'hover:bg-yellow-300 cursor-pointer ring-1 ring-slate-400' : ''} ${phase === 'memorize' ? 'opacity-0' : ''}`}>
            {isEntry && phase !== 'memorize' ? ARROW[board.direction] : isExit ? '✓' : isPicked && phase === 'result' ? '✗' : ''}
          </button>,
        )
      } else cells.push(<div key={key} />)
    }
  }

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={formatTime(cfg.timeLimit)} onTimeUp={onTimeUp} paused={phase === 'result'} />
      <div className="rounded-xl bg-white/10 px-4 py-2 text-center" aria-live="polite">
        <p className="text-white font-bold" data-testid="pinball-status">{status}</p>
        <p className="text-white/60 text-sm">{n}x{n} · {board.deflectors.length} deflectors{phase === 'result' && score ? ` · score ${score}` : ''}</p>
      </div>
      <div className="mx-auto grid aspect-square w-full max-w-[min(440px,calc(100dvh-420px))] min-w-[260px]" style={{ gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))` }} data-testid="pinball-board">
        {cells}
      </div>
    </div>
  )
}
