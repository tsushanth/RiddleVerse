// Math Crossword (phone: AdaptiveMathCrosswordPuzzleScreen). Tap an empty cell, then pick a number or operator from the
// pool. Check tells you which equations are wrong; the puzzle is solved when every equation is true.
import { useMemo, useState, useCallback, useRef } from 'react'
import PuzzleTimer from '../PuzzleTimer'
import { generateMathCrossword, allFilled, wrongEquations, placeValue, clearValue, showOp } from './mathCrosswordLogic.js'

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export default function MathCrosswordPuzzle({ puzzle, onAnswer }) {
  const initial = useMemo(() => generateMathCrossword(puzzle?.difficulty), [puzzle?.puzzleId, puzzle?.difficulty]) // eslint-disable-line react-hooks/exhaustive-deps
  const [state, setState] = useState(() => ({ grid: initial.grid, numbers: initial.numbers, operators: initial.operators }))
  const [sel, setSel] = useState(null)
  const [wrong, setWrong] = useState([])
  const [message, setMessage] = useState('')
  const done = useRef(false)

  const finish = useCallback((ok) => {
    if (done.current) return
    done.current = true
    onAnswer(ok, ok ? 'All equations correct' : 'Time up')
  }, [onAnswer])

  const onTimeUp = useCallback(() => finish(false), [finish])

  const wrongCells = useMemo(() => {
    const s = new Set()
    for (const i of wrong) for (const [r, c] of initial.equations[i].cells) s.add(`${r},${c}`)
    return s
  }, [wrong, initial.equations])

  const selCell = sel ? state.grid[sel[0]][sel[1]] : null
  const pool = selCell?.kind === 'operator' ? state.operators : selCell?.kind === 'number' ? state.numbers : null
  const poolEntries = pool
    ? Object.entries(pool).sort(([a], [b]) => (selCell.kind === 'number' ? Number(a) - Number(b) : a.localeCompare(b)))
    : []

  const choose = (value) => {
    if (!sel) return
    setState((s) => placeValue(s, sel[0], sel[1], value))
    setWrong([])
    setMessage('')
    setSel(null)
  }
  const clear = () => {
    if (!sel) return
    setState((s) => clearValue(s, sel[0], sel[1]))
    setWrong([])
  }
  const check = () => {
    if (!allFilled(state.grid)) { setMessage('Fill in every empty cell first.'); return }
    const w = wrongEquations(state.grid, initial.equations)
    if (w.length === 0) { finish(true); return }
    setWrong(w)
    setMessage(`${w.length} equation${w.length === 1 ? ' is' : 's are'} not right yet. Fix the highlighted cells and check again.`)
  }

  const filled = allFilled(state.grid)
  const cellPx = `min(${Math.floor(100 / initial.cols)}%, 44px)`

  return (
    <div className="space-y-4" data-testid="mathcrossword">
      <PuzzleTimer timerStr={fmt(initial.tier.seconds)} onTimeUp={onTimeUp} />
      <p className="text-white/80 text-sm text-center">
        Complete the equations: tap an empty cell, then pick a number or operator. Equations read left to right and top to bottom.
      </p>
      <div className="flex justify-center">
        <div
          role="grid"
          aria-label="Math crossword"
          className="grid gap-[2px] w-full"
          style={{ gridTemplateColumns: `repeat(${initial.cols}, ${cellPx})`, justifyContent: 'center' }}
        >
          {state.grid.map((row, r) => row.map((g, c) => {
            const key = `${r},${c}`
            if (g.kind === 'blocked') return <div key={key} aria-hidden="true" className="aspect-square" />
            const isSel = sel && sel[0] === r && sel[1] === c
            const text = g.kind === 'operator' || g.kind === 'equals' ? showOp(g.value) : g.value
            const base = 'aspect-square rounded-md flex items-center justify-center font-bold text-sm sm:text-base select-none'
            if (g.fixed) {
              return (
                <div key={key} role="gridcell" data-cell={key} data-kind={g.kind} aria-label={`row ${r + 1}, column ${c + 1}: ${text}`}
                  className={`${base} ${g.kind === 'equals' ? 'bg-white/10 text-white/70' : 'bg-white/90 text-slate-800'}`}>
                  {text}
                </div>
              )
            }
            const isWrong = wrongCells.has(key)
            return (
              <button
                key={key}
                type="button"
                role="gridcell"
                data-cell={key}
                data-kind={g.kind}
                aria-label={`row ${r + 1}, column ${c + 1}: ${text || `empty ${g.kind} cell`}`}
                aria-pressed={!!isSel}
                onClick={() => setSel(isSel ? null : [r, c])}
                className={`${base} border-2 ${isSel ? 'border-yellow-300 bg-yellow-200/90 text-slate-900' : isWrong ? 'border-red-400 bg-red-200/90 text-red-900' : text ? 'border-sky-300 bg-sky-200/90 text-slate-900' : 'border-dashed border-white/60 bg-white/10 text-white'}`}
              >
                {text || (g.kind === 'operator' ? '?' : '')}
              </button>
            )
          }))}
        </div>
      </div>

      <div className="min-h-[52px]">
        {selCell ? (
          <div className="space-y-2">
            <p className="text-white text-sm text-center">{selCell.kind === 'operator' ? 'Select an operator:' : 'Select a number:'}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {poolEntries.map(([v, n]) => (
                <button
                  key={v}
                  type="button"
                  disabled={n <= 0}
                  onClick={() => choose(v)}
                  aria-label={`${selCell.kind === 'operator' ? showOp(v) : v}, ${n} left`}
                  className="relative min-w-[44px] min-h-[44px] px-2 rounded-lg bg-white/20 hover:bg-white/30 disabled:opacity-30 text-white font-bold"
                >
                  {selCell.kind === 'operator' ? showOp(v) : v}
                  <span className="absolute -top-1 -right-1 text-[10px] bg-purple-600 rounded-full px-1">{n}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-white/50 text-sm text-center">Tap an empty cell to fill it.</p>
        )}
      </div>

      {message && <p role="status" className="text-yellow-200 text-sm text-center">{message}</p>}

      <div className="flex gap-3">
        <button type="button" onClick={clear} disabled={!selCell || !selCell.value}
          className="flex-1 min-h-[48px] rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white font-semibold">
          Clear
        </button>
        <button type="button" onClick={check} disabled={!filled}
          className="flex-1 min-h-[48px] rounded-xl bg-purple-500 hover:bg-purple-600 disabled:opacity-40 text-white font-semibold">
          Check
        </button>
      </div>
    </div>
  )
}
