import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import PuzzleTimer from './PuzzleTimer'
import { formatTime } from './puzzleUtils'
import { useTutorialOpen, activeNow } from '../../utils/tutorialPause.js'
import { generatePinball, simulate, entrySpot, edgeSpots, pinballConfig, pinballScore, SLASH } from './phonequick/pinballLogic.js'
import { levelOf } from './phonequick/phoneLevels.js'

const ARROW = { DOWN: '↓', UP: '↑', LEFT: '←', RIGHT: '→' }
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

// Result replay: one board cell per step, slow enough to follow each bounce, but a long path still finishes in about 7 seconds.
const stepMs = (steps) => Math.max(220, Math.min(420, Math.floor(7000 / Math.max(1, steps))))

/**
 * Pinball Physics (type key `pinballdeflector`): the phone's game, generated in the browser. A ball enters from the blue
 * launcher; each deflector ( / or \ ) turns it 90 degrees. Tap the edge spot where it leaves the board.
 * Easy keeps the deflectors on the board the whole time. Medium and up follow the phone: the deflectors show for a few
 * seconds with a countdown on the board, then hide. The countdown (and the puzzle timer) only start once the board is on
 * screen, so a player who is still reading the page above does not miss them.
 * After a pick (or when time runs out) the ball is shown travelling from the launcher to the real exit, then the exit is
 * marked (and the pick, if it was wrong).
 */
export default function PinballDeflectorPuzzle({ puzzle, onAnswer }) {
  const level = puzzle?.level ?? puzzle?.difficulty
  const cfg = pinballConfig(level)
  const alwaysShown = levelOf(level) === 1 // Easy: no memory step
  const board = useMemo(() => generatePinball(level), [puzzle?.puzzleId]) // eslint-disable-line react-hooks/exhaustive-deps
  const { path, exit } = useMemo(() => simulate(board), [board])
  const entry = entrySpot(board)
  // The ball's route for the replay: launcher, every board cell it crosses, then the exit spot (path ends there).
  const route = useMemo(() => [entry, ...path], [entry.row, entry.col, path]) // eslint-disable-line react-hooks/exhaustive-deps
  const [phase, setPhase] = useState(alwaysShown ? 'guess' : 'memorize') // memorize | guess | result
  const [left, setLeft] = useState(Math.round(board.memoryMs / 1000))
  const [onScreen, setOnScreen] = useState(false)
  const [picked, setPicked] = useState(null)
  const [step, setStep] = useState(0) // index into route of the ball during the replay
  const [score, setScore] = useState(0)
  const times = useRef({ memoStart: activeNow(), guessStart: alwaysShown ? activeNow() : 0 })
  const boardRef = useRef(null)
  const helpOpen = useTutorialOpen()
  const still = reducedMotion()

  useEffect(() => {
    setPhase(alwaysShown ? 'guess' : 'memorize'); setLeft(Math.round(board.memoryMs / 1000)); setPicked(null); setStep(0); setScore(0)
    times.current = { memoStart: activeNow(), guessStart: alwaysShown ? activeNow() : 0 }
  }, [board]) // eslint-disable-line react-hooks/exhaustive-deps

  // Start the memorise countdown only when most of the board is visible.
  useEffect(() => {
    const el = boardRef.current
    if (!el || typeof IntersectionObserver === 'undefined') { setOnScreen(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setOnScreen(true) }, { threshold: 0.6 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // Memorise countdown (paused while the how-to-play dialog is open or the board is off screen), then the deflectors hide.
  useEffect(() => {
    if (phase !== 'memorize' || helpOpen || !onScreen) return
    const t = setTimeout(() => {
      if (left <= 1) { setPhase('guess'); times.current.guessStart = activeNow() } else setLeft(left - 1)
    }, 1000)
    return () => clearTimeout(t)
  }, [phase, left, helpOpen, onScreen])

  const replayDone = phase === 'result' && (still || step >= route.length - 1)

  // Result: move the ball one cell at a time from the launcher to the exit, then report 2.5 seconds after it lands.
  useEffect(() => {
    if (phase !== 'result') return
    if (!replayDone) {
      const t = setTimeout(() => setStep((n) => n + 1), step === 0 ? 400 : stepMs(route.length))
      return () => clearTimeout(t)
    }
    const right = !!picked && !!exit && picked.row === exit.row && picked.col === exit.col
    const t = setTimeout(() => onAnswer(right, picked ? `${right ? 'Right exit' : 'Wrong exit'}, score ${score}` : 'timeout'), 2500)
    return () => clearTimeout(t)
  }, [phase, step, replayDone, route.length, picked, exit, score, onAnswer])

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
    setStep(0)
    setPhase('result')
  }

  const onTimeUp = useCallback(() => { setPhase((p) => (p === 'result' ? p : 'result')) }, [])

  const n = board.size
  const span = n + 2 // one ring of edge spots around the board
  const deflectorAt = new Map(board.deflectors.map((d) => [`${d.row},${d.col}`, d.type]))
  const reached = still && phase === 'result' ? route.length - 1 : step
  const drawn = new Set(phase === 'result' ? route.slice(1, reached + 1).map((p) => `${p.row},${p.col}`) : [])
  const same = (a, b) => !!a && !!b && a.row === b.row && a.col === b.col
  const spots = edgeSpots(n)
  const isSpot = (r, c) => spots.some((s) => s.row === r && s.col === c)
  const right = same(picked, exit)

  const status = phase === 'memorize'
    ? `Memorize deflector positions: ${left}s`
    : phase === 'guess'
      ? (alwaysShown ? 'Select where the ball will end up' : 'Deflectors hidden. Select where the ball will end up')
      : !replayDone ? (picked ? 'Watch the ball…' : 'Time is up. Watch the ball…')
        : right ? 'Correct! 🎉' : picked ? 'Incorrect ❌' : 'Time is up ❌'

  const cells = []
  for (let r = -1; r <= n; r++) {
    for (let c = -1; c <= n; c++) {
      const key = `${r},${c}`
      const inside = r >= 0 && c >= 0 && r < n && c < n
      if (inside) {
        const t = deflectorAt.get(key)
        const showDeflector = t && (phase !== 'guess' || alwaysShown)
        const onPath = drawn.has(key)
        cells.push(
          <div key={key} className={`relative border border-slate-400/60 transition-colors ${onPath ? 'bg-yellow-200' : 'bg-slate-50'}`} data-cell={key}>
            {showDeflector && (
              <svg viewBox="0 0 10 10" className="absolute inset-[12%]" data-deflector={t === SLASH ? '/' : '\\'} aria-label={t === SLASH ? 'deflector /' : 'deflector \\'}>
                <line x1={1} y1={t === SLASH ? 9 : 1} x2={9} y2={t === SLASH ? 1 : 9} stroke="#334155" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            )}
          </div>,
        )
      } else if (isSpot(r, c)) {
        const spot = { row: r, col: c }
        const isEntry = same(spot, entry)
        const isExit = replayDone && same(spot, exit)
        const isPicked = same(spot, picked)
        const wrongPick = replayDone && isPicked && !isExit
        const tone = isExit ? 'bg-green-500 text-white' : wrongPick ? 'bg-red-500 text-white' : isEntry ? 'bg-blue-600 text-white'
          : isPicked ? 'bg-yellow-300 text-slate-700' : 'bg-white/70 text-slate-500'
        cells.push(
          <div key={key} className="flex items-center justify-center">
            <button type="button" disabled={phase !== 'guess' || isEntry} onClick={() => choose(spot)} data-spot={key}
              aria-label={isEntry ? `Ball enters here, going ${board.direction.toLowerCase()}` : `Exit row ${r + 1}, column ${c + 1}`}
              className={`w-[70%] aspect-square rounded-full flex items-center justify-center text-xs sm:text-sm font-bold ${tone} ${phase === 'guess' && !isEntry ? 'hover:bg-yellow-300 cursor-pointer ring-1 ring-slate-400' : ''} ${phase === 'memorize' && !isEntry ? 'opacity-40' : ''}`}>
              {isEntry ? ARROW[board.direction] : isExit ? '✓' : wrongPick ? '✗' : ''}
            </button>
          </div>,
        )
      } else cells.push(<div key={key} />)
    }
  }

  // The ball: one element positioned over the grid, sliding from cell to cell during the replay.
  const ballAt = route[Math.min(reached, route.length - 1)]
  const showBall = phase === 'result' // the launcher arrow marks the start until then
  const ballStyle = {
    width: `${100 / span}%`, height: `${100 / span}%`,
    left: `${((ballAt.col + 1) * 100) / span}%`, top: `${((ballAt.row + 1) * 100) / span}%`,
    transition: phase === 'result' && !still ? `left ${stepMs(route.length)}ms linear, top ${stepMs(route.length)}ms linear` : 'none',
  }

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={formatTime(cfg.timeLimit)} onTimeUp={onTimeUp} paused={phase !== 'guess'} />
      <div className="rounded-xl bg-white/10 px-4 py-2 text-center" aria-live="polite">
        <p className="text-white font-bold" data-testid="pinball-status">{status}</p>
        <p className="text-white/60 text-sm">{n}x{n} · {board.deflectors.length} deflectors{alwaysShown ? '' : ` · shown for ${Math.round(board.memoryMs / 1000)}s`}{phase === 'result' && replayDone && score ? ` · score ${score}` : ''}</p>
      </div>
      <div ref={boardRef} className="relative mx-auto aspect-square w-full max-w-[min(440px,calc(100dvh-420px))] min-w-[260px]" data-testid="pinball-board" data-phase={phase}>
        <div className="grid h-full w-full" style={{ gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${span}, minmax(0, 1fr))` }}>
          {cells}
        </div>
        {showBall && (
          <div className="pointer-events-none absolute flex items-center justify-center" style={ballStyle} data-testid="pinball-ball" data-at={`${ballAt.row},${ballAt.col}`}>
            <span className="block w-[38%] aspect-square rounded-full bg-slate-700 shadow-md ring-2 ring-white/80" />
          </div>
        )}
        {phase === 'memorize' && (
          <div className="pointer-events-none absolute right-1 top-1 flex flex-col items-center rounded-xl bg-indigo-700/90 px-3 py-1 text-white shadow-lg" data-testid="pinball-countdown">
            <span className="text-2xl font-extrabold leading-none">{left}</span>
            <span className="text-[10px] uppercase tracking-wide">{onScreen ? 'memorize' : 'ready'}</span>
          </div>
        )}
      </div>
    </div>
  )
}
