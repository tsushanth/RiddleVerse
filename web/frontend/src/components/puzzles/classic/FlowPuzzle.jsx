// --- web classic puzzles --- Flow Puzzle screen (port of android FlowPuzzleScreen.kt)
import { useState, useRef, useEffect } from 'react'
import * as F from './flowLogic'
import { randomSeed } from './rng'
import { tierFromPuzzle, getBest, submitBest } from './common'
import { ClassicFrame, ResultDialog, useClassicSession, useGameKeys, KEY_DIR, btnClass, summaryAnswer } from './ClassicShell'
import { useTutorialOpen } from '../../../utils/tutorialPause'

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

const MESSAGES = {
  endpoint: 'You cannot pass through another colour\u2019s dot.',
  blocked: 'That square already has another line.',
}

export default function FlowPuzzle({ puzzle, onAnswer }) {
  const tier = tierFromPuzzle(puzzle)
  const session = useClassicSession('flowpuzzle', tier)
  const [game, setGame] = useState(() => F.newGame(tier, randomSeed()))
  const [active, setActive] = useState(-1)
  const [timeLeft, setTimeLeft] = useState(game.timeLimit)
  const [status, setStatus] = useState('playing') // playing | won | lost
  const [message, setMessage] = useState('')
  const [newBest, setNewBest] = useState(false)
  const best = useRef(getBest('flowpuzzle', tier)).current
  const reported = useRef(false)
  const dragging = useRef(false)
  const board = useRef(null)
  const tutorialOpen = useTutorialOpen()
  const n = game.n
  const playing = status === 'playing'
  const score = status === 'won' ? F.scoreFor(game, timeLeft) : 0

  // Countdown (stops while a tutorial is open, like every other timed game).
  useEffect(() => {
    if (!playing || tutorialOpen) return undefined
    const t = setInterval(() => setTimeLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [playing, tutorialOpen])

  useEffect(() => {
    if (playing && timeLeft === 0) {
      setGame((g) => F.withSolution(g))
      setActive(-1)
      setStatus('lost')
      session.finish(false, { score: 0, moves: game.moves })
    }
  }, [timeLeft]) // eslint-disable-line

  useEffect(() => {
    if (playing && !game.shown && F.isSolved(game)) {
      setStatus('won')
      setActive(-1)
      const final = F.scoreFor(game, timeLeft)
      setNewBest(submitBest('flowpuzzle', tier, final, false))
      session.finish(true, { score: final, moves: game.moves })
    }
  }, [game]) // eslint-disable-line

  const cellAt = (e) => {
    const r = board.current?.getBoundingClientRect()
    if (!r) return -1
    const x = Math.floor(((e.clientX - r.left) / r.width) * n)
    const y = Math.floor(((e.clientY - r.top) / r.height) * n)
    if (x < 0 || y < 0 || x >= n || y >= n) return -1
    return y * n + x
  }

  const tryExtend = (g, p, idx) => {
    const { game: next, result } = F.extendPath(g, p, idx)
    if (MESSAGES[result]) { setMessage(MESSAGES[result]); session.mistake() } else if (result === 'ok') setMessage('')
    return next
  }

  const onDown = (e) => {
    if (!playing) return
    const idx = cellAt(e)
    if (idx < 0) return
    const dot = F.endpointAt(game, idx)
    if (dot >= 0) {
      // Pressing a dot starts that colour's line again from this dot (Android behaviour).
      setGame(F.startPath(game, dot, idx))
      setActive(dot)
      setMessage('')
    } else if (active >= 0) {
      // Tap mode: a tap next to the active line's end extends it.
      setGame(tryExtend(game, active, idx))
    } else {
      const owner = F.ownerAt(game, idx)
      if (owner >= 0) setActive(owner)
      else return
    }
    dragging.current = true
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
  }

  const onMove = (e) => {
    if (!dragging.current || active < 0 || !playing) return
    const idx = cellAt(e)
    if (idx < 0) return
    setGame((g) => {
      const tail = g.paths[active][g.paths[active].length - 1]
      if (tail === undefined || tail === idx) return g
      return tryExtend(g, active, idx)
    })
  }

  const onUp = () => { dragging.current = false }

  const giveUp = () => {
    setGame(F.withSolution(game))
    setActive(-1)
    setStatus('lost')
    session.finish(false, { score: 0, moves: game.moves })
  }

  // Keyboard: number keys 1..9, 0 pick colour A..J (starting at its first dot), arrow keys / WASD draw.
  useGameKeys((e) => {
    if (!playing) return false
    const letter = /^[0-9]$/.test(e.key) ? (Number(e.key) + 9) % 10 : -1
    if (letter >= 0 && letter < game.pairs.length) {
      setGame(F.startPath(game, letter, game.pairs[letter].start))
      setActive(letter)
      setMessage('')
      return true
    }
    const d = KEY_DIR[e.key]
    if (!d || active < 0) return false
    const path = game.paths[active]
    const tail = path[path.length - 1]
    if (tail === undefined) return true
    const [x, y] = F.xy(n, tail)
    const [nx, ny] = d === 'up' ? [x, y - 1] : d === 'down' ? [x, y + 1] : d === 'left' ? [x - 1, y] : [x + 1, y]
    if (nx < 0 || ny < 0 || nx >= n || ny >= n) return true
    setGame(tryExtend(game, active, ny * n + nx))
    return true
  }, playing)

  const done = F.completedCount(game)

  return (
    <ClassicFrame
      game="flowpuzzle" tier={tier}
      subtitle="Drag from a dot to its matching dot. Lines cannot cross."
      stats={[['Time', fmt(timeLeft)], ['Linked', `${done}/${game.pairs.length}`], ['Moves', game.moves], ['Best', best ?? '-']]}
    >
      <div
        ref={board}
        className="relative mx-auto w-full max-w-[420px] aspect-square bg-black/25 rounded-2xl overflow-hidden"
        style={{ touchAction: 'none' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        role="application" aria-label={`Flow board ${n} by ${n}, ${done} of ${game.pairs.length} colours linked`}
      >
        <svg viewBox={`0 0 ${n} ${n}`} className="absolute inset-0 w-full h-full" aria-hidden="true">
          {Array.from({ length: n + 1 }, (_, i) => (
            <g key={i} stroke="rgba(255,255,255,0.12)" strokeWidth={0.03}>
              <line x1={i} y1={0} x2={i} y2={n} />
              <line x1={0} y1={i} x2={n} y2={i} />
            </g>
          ))}
          {game.paths.map((path, p) => {
            if (path.length < 1) return null
            const color = game.pairs[p].color
            const pts = path.map((idx) => { const [x, y] = F.xy(n, idx); return `${x + 0.5},${y + 0.5}` }).join(' ')
            return (
              <g key={p}>
                {path.map((idx) => { const [x, y] = F.xy(n, idx); return <rect key={idx} x={x} y={y} width={1} height={1} fill={color} opacity={0.18} /> })}
                {path.length > 1 && <polyline points={pts} fill="none" stroke={color} strokeWidth={0.36} strokeLinecap="round" strokeLinejoin="round" />}
              </g>
            )
          })}
          {game.pairs.map((pair, p) => [pair.start, pair.end].map((idx) => {
            const [x, y] = F.xy(n, idx)
            return (
              <g key={`${p}-${idx}`}>
                <circle cx={x + 0.5} cy={y + 0.5} r={0.36} fill={pair.color} stroke={active === p ? '#fff' : 'none'} strokeWidth={0.07} />
                <text x={x + 0.5} y={y + 0.5} textAnchor="middle" dominantBaseline="central" fontSize={0.38} fontWeight="700" fill="#fff">{pair.label}</text>
              </g>
            )
          }))}
        </svg>
        <span className="sr-only">{game.pairs.map((pair, p) => `${pair.label}: ${F.isPathComplete(game, p) ? 'linked' : 'not linked'}`).join(', ')}</span>
      </div>
      <p className="min-h-[1.25rem] text-center text-sm text-amber-200" aria-live="polite">{message}</p>
      <div className="grid grid-cols-3 gap-2">
        <button className={btnClass} disabled={!playing} onClick={() => { setGame(F.clearAll(game)); setActive(-1); setMessage('') }}>Clear all</button>
        <button className={btnClass} disabled={!playing} onClick={giveUp}>Give up</button>
        <button
          className={btnClass}
          onClick={() => {
            if (reported.current) return
            if (playing) session.finish(false, { score: 0, moves: game.moves })
            reported.current = true
            onAnswer(status === 'won', summaryAnswer([`Score ${score}`, `${game.moves} moves`]))
          }}
        >
          Next
        </button>
      </div>
      {status !== 'playing' && (
        <ResultDialog
          success={status === 'won'}
          headline={status === 'won' ? 'All colours linked!' : timeLeft === 0 ? 'Time is up' : 'Here is a solution'}
          lines={status === 'won'
            ? [`Score: ${score}`, `Time left: ${fmt(timeLeft)}`, `Moves: ${game.moves}`, ...(newBest ? ['New best!'] : [])]
            : ['Every square is filled by one solution line.', 'Score: 0']}
          onContinue={() => {
            if (reported.current) return
            reported.current = true
            onAnswer(status === 'won', summaryAnswer([`Score ${score}`, `${game.moves} moves`]))
          }}
        />
      )}
    </ClassicFrame>
  )
}
