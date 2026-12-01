import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Check, ChevronRight, Lightbulb } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField } from './puzzleUtils'
import { PuzzleDataProblem } from './PuzzleFallback'
import { trackPuzzleEvent, newSessionId } from '../../utils/puzzleEvents'
import { activeNow } from '../../utils/tutorialPause'
import {
  ACROSS, DOWN, buildCrossword, cellKey, countEmpty, firstEmptyCell, isGridCorrect, isWordSolved, isWhite,
} from './crossword/crosswordModel'
import {
  BASE_SCORE, HINT_COST_PER_LETTER, STUCK_MS, currentWord, hintCost, hintInfo, initState, isLocked, reduce, revealedCount, score,
} from './crossword/crosswordState'

const dirName = (d) => (d === ACROSS ? 'Across' : 'Down')
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
export const clueLabel = (w) => `${w.number} ${dirName(w.dir)}`

// Scroll `el` into view inside its own scrolling list only (never moves the page).
function scrollWithin(container, el) {
  if (!container || !el) return
  const c = container.getBoundingClientRect()
  const e = el.getBoundingClientRect()
  if (e.top < c.top) container.scrollTop -= c.top - e.top
  else if (e.bottom > c.bottom) container.scrollTop += e.bottom - c.bottom
}

export default function CrosswordPuzzle({ puzzle, onAnswer }) {
  const model = useMemo(
    () => buildCrossword(parseJsonField(puzzle.question), parseJsonField(puzzle.answer)),
    [puzzle.puzzleId, puzzle.question, puzzle.answer],
  )
  if (!model) {
    return <PuzzleDataProblem puzzleType="crossword" puzzle={puzzle} detail="unreadable crossword data" />
  }
  return <CrosswordBoard key={puzzle.puzzleId} puzzle={puzzle} model={model} onAnswer={onAnswer} />
}

export function CrosswordBoard({ puzzle, model, onAnswer }) {
  const [state, dispatch] = useReducer((s, a) => reduce(model, s, a), model, (m) => initState(m))
  const [solved, setSolved] = useState(false)
  const [notice, setNotice] = useState('')
  const [stuck, setStuck] = useState(false)
  const inputRefs = useRef({})
  const clueRefs = useRef({})
  const clusterRef = useRef(null)
  const downActive = useRef(null)
  const wantFocus = useRef(typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches)
  const solvedRef = useRef(false)
  const session = useRef({ id: newSessionId(), hints: 0, done: false, t0: activeNow() })

  const word = currentWord(model, state)
  const info = hintInfo(model, state)
  const cost = hintCost(state)
  const empties = countEmpty(model, state.grid)
  const inWord = useMemo(() => new Set((word?.cells || []).map((x) => cellKey(x.r, x.c))), [word])
  const wordSig = word ? word.cells.map(({ r, c }) => state.grid[r][c] || '_').join('') : ''
  const diff = puzzle.difficulty

  // --- telemetry: start / hint / complete / fail / abandon (same batched, privacy-gated sink the word games use)
  useEffect(() => {
    const s = session.current
    trackPuzzleEvent('start', 'crossword', { difficulty: diff, sessionId: s.id })
    return () => {
      if (!s.done) trackPuzzleEvent('abandon', 'crossword', { difficulty: diff, sessionId: s.id, durationMs: activeNow() - s.t0, hintsUsed: s.hints })
    }
  }, [diff])
  const finish = (ok) => {
    const s = session.current
    if (s.done) return
    s.done = true
    trackPuzzleEvent(ok ? 'complete' : 'fail', 'crossword', {
      difficulty: diff, sessionId: s.id, durationMs: activeNow() - s.t0, hintsUsed: s.hints, score: ok ? score(state) : 0,
    })
  }

  // --- keep the typing cursor on the selected square
  const ar = state.active?.r
  const ac = state.active?.c
  useEffect(() => {
    if (!wantFocus.current || ar == null) return
    inputRefs.current[cellKey(ar, ac)]?.focus({ preventScroll: true })
  }, [ar, ac, state.direction])

  // --- the active clue scrolls into view inside its list
  useEffect(() => {
    if (!word) return
    const el = clueRefs.current[word.id]
    scrollWithin(el?.closest('[data-cluelist]'), el)
  }, [word?.id])

  // --- stuck: no change in the active word for STUCK_MS -> offer the Hint button (never auto-reveal)
  useEffect(() => {
    setStuck(false)
    if (solved || !word) return undefined
    const t = setTimeout(() => setStuck(true), STUCK_MS)
    return () => clearTimeout(t)
  }, [word?.id, wordSig, solved])

  // Keep the whole grid + clue bar on screen after a tap that happened far away (a clue in the list below the grid).
  const ensureClusterVisible = () => {
    const el = clusterRef.current
    if (!el || typeof window === 'undefined') return
    const rect = el.getBoundingClientRect()
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) return
    el.scrollIntoView?.({ block: rect.height > window.innerHeight ? 'start' : 'nearest', behavior: 'smooth' })
  }

  const selectClue = (w) => {
    if (solved) return
    wantFocus.current = true
    dispatch({ type: 'SELECT_WORD', wordId: w.id })
    setNotice('')
    ensureClusterVisible()
  }

  const setDirection = (dir) => {
    if (solved) return
    wantFocus.current = true
    dispatch({ type: 'SET_DIRECTION', dir })
    setNotice('')
    ensureClusterVisible()
  }

  const useHint = (kind, e) => {
    if (solved) return
    const entry = kind === 'letter' ? info.letter : info.word
    if (!entry.enabled) return
    wantFocus.current = (e?.detail || 0) > 0 // pointer press: back to typing; keyboard press: stay on the button
    dispatch({ type: kind === 'letter' ? 'HINT_LETTER' : 'HINT_WORD' })
    session.current.hints += 1
    trackPuzzleEvent('hint', 'crossword', { difficulty: diff, sessionId: session.current.id, hintsUsed: session.current.hints })
    setStuck(false)
    setNotice(kind === 'letter'
      ? `Revealed 1 letter. It is locked. Cost ${entry.cost} points.`
      : `Revealed ${plural(entry.cost / HINT_COST_PER_LETTER, 'letter', 'letters')} of ${clueLabel(info.activeWord)}. They are locked. Cost ${entry.cost} points.`)
  }

  const checkSolution = () => {
    if (solved) return
    if (empties > 0) {
      const cell = firstEmptyCell(model, state.grid)
      wantFocus.current = true
      dispatch({ type: 'FOCUS_CELL', r: cell.r, c: cell.c })
      setNotice(`Not finished yet: ${plural(empties, 'square is', 'squares are')} still empty. I moved you to the next empty square. Check Solution works once every square is filled.`)
      ensureClusterVisible()
      return
    }
    if (isGridCorrect(model, state.grid)) {
      solvedRef.current = true
      setSolved(true)
      setNotice('')
      finish(true)
      setTimeout(() => onAnswer(true, 'solved'), 800)
    } else {
      finish(false)
      onAnswer(false, 'incomplete')
    }
  }

  const handleTimeUp = useCallback(() => {
    if (solvedRef.current) return
    const s = session.current
    if (!s.done) {
      s.done = true
      trackPuzzleEvent('fail', 'crossword', { difficulty: diff, sessionId: s.id, durationMs: activeNow() - s.t0, hintsUsed: s.hints, score: 0 })
    }
    onAnswer(false, 'timeout')
  }, [onAnswer, diff])

  // --- grid input
  const onCellDown = (r, c) => {
    downActive.current = !!state.active && state.active.r === r && state.active.c === c
  }
  const onCellClick = (r, c) => {
    if (solved) return
    wantFocus.current = true
    dispatch({ type: 'CLICK_CELL', r, c, wasActive: downActive.current ?? (state.active?.r === r && state.active?.c === c) })
    downActive.current = null
    setNotice('')
  }
  const onCellChange = (r, c, e) => {
    if (solved) return
    const prev = state.grid[r][c]
    const v = e.target.value.toUpperCase().replace(/[^A-Z]/g, '')
    const letter = !v ? '' : (v.length > 1 && prev ? (v.replace(prev, '').slice(-1) || v.slice(-1)) : v.slice(-1))
    wantFocus.current = true
    dispatch({ type: 'TYPE', r, c, letter })
  }
  const onCellKey = (r, c, e) => {
    if (solved || e.ctrlKey || e.metaKey || e.altKey) return
    const locked = isLocked(state, r, c)
    const arrows = { ArrowRight: [ACROSS, 1], ArrowLeft: [ACROSS, -1], ArrowDown: [DOWN, 1], ArrowUp: [DOWN, -1] }
    if (arrows[e.key]) {
      e.preventDefault()
      wantFocus.current = true
      dispatch({ type: 'ARROW', r, c, dir: arrows[e.key][0], sign: arrows[e.key][1] })
    } else if (e.key === ' ') {
      // Space flips Across/Down on the selected square, the usual crossword shortcut.
      e.preventDefault()
      wantFocus.current = true
      dispatch({ type: 'CLICK_CELL', r, c, wasActive: true })
    } else if (e.key === 'Backspace' && (locked || !state.grid[r][c])) {
      e.preventDefault()
      wantFocus.current = true
      dispatch({ type: 'BACKSPACE_EMPTY', r, c })
    } else if (locked && /^[a-zA-Z]$/.test(e.key)) {
      e.preventDefault()
      wantFocus.current = true
      dispatch({ type: 'TYPE', r, c, letter: e.key.toUpperCase() })
    }
  }

  const big = model.cols <= 7
  const cellSize = big ? 'w-11 h-11 sm:w-12 sm:h-12 text-lg sm:text-xl' : 'w-8 h-8 sm:w-10 sm:h-10 text-sm sm:text-base'
  const letterHintOn = info.letter.enabled
  const highlightLetter = stuck && letterHintOn
  const highlightWord = stuck && !letterHintOn && info.word.enabled
  const hintBtn = 'relative min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold border-2 transition-colors text-left disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white'
  const hintIdle = 'border-amber-300/70 bg-amber-500/10 text-amber-100 hover:bg-amber-500/25'
  const hintStuck = 'border-amber-200 bg-amber-300 text-black'
  const pulseRing = <span aria-hidden="true" className="pointer-events-none absolute -inset-1 rounded-2xl ring-4 ring-amber-300 motion-safe:animate-pulse" />
  const full = empties === 0

  const renderClue = (w) => {
    const active = word?.id === w.id
    const done = isWordSolved(model, w, state.grid)
    return (
      <li key={w.id}>
        <button
          type="button"
          ref={(el) => { clueRefs.current[w.id] = el }}
          onClick={() => selectClue(w)}
          aria-current={active ? 'true' : undefined}
          disabled={solved}
          data-clue={w.id}
          className={`w-full min-h-[44px] flex items-start gap-2 text-left rounded-lg border-l-4 pl-2 pr-2 py-2 text-sm cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            active ? 'border-purple-300 bg-purple-500/30 text-white font-semibold' : 'border-transparent hover:bg-white/10'
          } ${done && !active ? 'text-white/40' : done ? 'text-white/70' : 'text-white/90'}`}
        >
          <span className="w-5 shrink-0 text-right font-bold">{w.number}</span>
          <span className="flex-1">
            {w.clue} <span className="whitespace-nowrap text-white/60">({w.length})</span>
            <span className="sr-only">, {dirName(w.dir)}, {plural(w.length, 'letter', 'letters')}{done ? ', solved' : ''}{active ? ', selected' : ''}</span>
          </span>
          <span className="w-5 shrink-0 flex justify-center pt-0.5" aria-hidden="true">
            {done ? <Check size={16} className="text-green-300" /> : active ? <ChevronRight size={16} /> : null}
          </span>
          {done && <span className="text-xs font-semibold text-green-300 shrink-0 self-center" aria-hidden="true">Solved</span>}
        </button>
      </li>
    )
  }

  return (
    <div className="space-y-4">
      <PuzzleTimer timerStr={puzzle.timer || '5:00'} onTimeUp={handleTimeUp} paused={solved} />

      <p className="text-white/50 text-xs uppercase tracking-widest font-semibold text-center">Crossword</p>

      <div ref={clusterRef} className="space-y-3">
        {/* Current clue: always says what you are solving */}
        <div className="rounded-xl border-2 border-purple-300/60 bg-white/10 p-3 space-y-3" data-testid="current-clue">
          <p className="text-white text-base leading-snug" aria-live="polite" aria-atomic="true">
            {word ? (
              <>
                <span className="font-bold">{clueLabel(word)} ({plural(word.length, 'letter', 'letters')}):</span>{' '}
                <span>{word.clue}</span>
              </>
            ) : (
              <span className="font-semibold">Step 1: tap a square in the grid, or tap a clue below.</span>
            )}
          </p>
          <div role="group" aria-label="Typing direction" className="flex items-center gap-2">
            <span className="text-white/70 text-sm">Direction:</span>
            {[ACROSS, DOWN].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                aria-pressed={word?.dir === d}
                disabled={solved}
                className={`min-h-[44px] px-4 rounded-full text-sm font-semibold cursor-pointer transition-colors border-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  word?.dir === d ? 'bg-purple-500 border-white text-white' : 'bg-white/10 border-transparent text-white/70 hover:bg-white/20'
                }`}
              >
                {word?.dir === d ? '✓ ' : ''}{dirName(d)}
              </button>
            ))}
          </div>

          <div role="group" aria-label="Hints" className="space-y-2">
            {stuck && !solved && (letterHintOn || info.word.enabled) ? (
              <p role="status" className="flex items-center gap-2 text-amber-200 font-bold text-sm" data-testid="stuck-callout">
                <Lightbulb size={18} aria-hidden="true" /> Stuck? Tap Hint
              </p>
            ) : (
              <p className="text-white/70 text-sm">Need help? Press a hint. Each letter revealed costs {HINT_COST_PER_LETTER} points.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={(e) => useHint('letter', e)}
                disabled={solved || !letterHintOn}
                data-testid="hint-letter"
                className={`${hintBtn} ${highlightLetter ? hintStuck : hintIdle}`}
              >
                {highlightLetter && pulseRing}
                Hint: reveal this letter ({letterHintOn ? `-${info.letter.cost} pts` : 'off'})
              </button>
              <button
                type="button"
                onClick={(e) => useHint('word', e)}
                disabled={solved || !info.word.enabled}
                data-testid="hint-word"
                className={`${hintBtn} ${highlightWord ? hintStuck : hintIdle}`}
              >
                {highlightWord && pulseRing}
                Hint: reveal this word ({info.word.enabled ? `-${info.word.cost} pts` : 'off'})
              </button>
            </div>
            {(!letterHintOn || !info.word.enabled) && word && (
              <p className="text-white/60 text-xs">
                {!letterHintOn ? `Letter hint is off: ${info.letter.reason} ` : ''}{!info.word.enabled ? `Word hint is off: ${info.word.reason}` : ''}
              </p>
            )}
            <p className="text-white/70 text-sm" data-testid="score-line">
              Puzzle score: <span className="font-semibold text-white">{score(state)}</span> of {BASE_SCORE}
              {cost > 0 ? ` (hints so far: -${cost})` : ''}
            </p>
          </div>
          {notice && <p role="status" className="text-amber-100 text-sm" data-testid="notice">{notice}</p>}
        </div>

        {/* Grid */}
        <div className="flex justify-center overflow-x-auto">
          <div
            role="group"
            aria-label={`Crossword grid, ${model.rows} rows by ${model.cols} columns`}
            className="inline-grid gap-0.5"
            style={{ gridTemplateColumns: `repeat(${model.cols}, auto)` }}
          >
            {Array.from({ length: model.rows }).flatMap((_, ri) =>
              Array.from({ length: model.cols }).map((__, ci) => {
                const key = cellKey(ri, ci)
                if (!isWhite(model, ri, ci)) {
                  return <div key={key} aria-hidden="true" className={`${cellSize} rounded-sm bg-black/60`} />
                }
                const num = model.numbers[key]
                const isActive = state.active?.r === ri && state.active?.c === ci
                const inActiveWord = inWord.has(key)
                const letter = state.grid[ri][ci]
                const locked = isLocked(state, ri, ci)
                const label = `Row ${ri + 1}, column ${ci + 1}${num ? `, clue number ${num}` : ''}, ${letter ? `letter ${letter}` : 'empty'}${locked ? ', revealed by hint, locked' : ''}${inActiveWord ? ', in the selected word' : ''}`
                return (
                  <div
                    key={key}
                    className={`relative ${cellSize} flex items-center justify-center rounded-sm cursor-pointer transition-colors border-2 ${locked ? 'border-b-4 !border-b-amber-300 ' : ''}${
                      isActive
                        ? 'bg-purple-500/60 border-white'
                        : inActiveWord
                        ? 'bg-purple-500/30 border-purple-300'
                        : 'bg-white/10 border-transparent'
                    }`}
                  >
                    {num && (
                      <span aria-hidden="true" className="absolute top-0 left-0.5 text-[9px] text-white/70 leading-none pointer-events-none">{num}</span>
                    )}
                    {locked && (
                      <span aria-hidden="true" className="absolute bottom-0 right-0.5 text-[9px] font-bold text-amber-200 leading-none pointer-events-none">H</span>
                    )}
                    <input
                      ref={(el) => { inputRefs.current[key] = el }}
                      type="text"
                      value={letter}
                      readOnly={locked}
                      aria-readonly={locked || undefined}
                      aria-label={label}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      onMouseDown={() => onCellDown(ri, ci)}
                      onClick={() => onCellClick(ri, ci)}
                      onChange={(e) => onCellChange(ri, ci, e)}
                      onKeyDown={(e) => onCellKey(ri, ci, e)}
                      onFocus={() => dispatch({ type: 'FOCUS_CELL', r: ri, c: ci })}
                      className={`w-full h-full bg-transparent text-center font-bold uppercase focus:outline-none cursor-pointer caret-transparent ${
                        locked ? 'text-amber-200' : 'text-white'
                      }`}
                      disabled={solved}
                    />
                  </div>
                )
              }),
            )}
          </div>
        </div>
        {revealedCount(state) > 0 && (
          <p className="text-white/70 text-xs text-center">H = letter revealed by a hint (locked, with a bar underneath)</p>
        )}
      </div>

      {/* Clues */}
      <div className="space-y-2">
        <p className="text-white text-sm font-semibold" data-testid="clue-instruction">
          Tap a clue to jump to it in the grid. Need help? Press Hint.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[[ACROSS, model.across], [DOWN, model.down]].map(([d, list]) =>
            list.length > 0 && (
              <section key={d} aria-label={`${dirName(d)} clues`}>
                <h3 className="text-white/80 text-xs uppercase tracking-widest mb-2 font-semibold">{dirName(d)}</h3>
                <ul data-cluelist={d} className="space-y-1 max-h-56 overflow-y-auto pr-1">
                  {list.map(renderClue)}
                </ul>
              </section>
            ),
          )}
        </div>
      </div>

      {solved && (
        <p role="status" className="text-center text-green-300 font-bold">Solved! Puzzle score {score(state)}</p>
      )}

      {!solved && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={checkSolution}
            aria-describedby="crossword-check-help"
            data-testid="check"
            className={`w-full font-semibold py-3 rounded-xl transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              full ? 'bg-green-500 hover:bg-green-600 text-white' : 'border-2 border-white/40 text-white/80 hover:bg-white/10'
            }`}
          >
            Check Solution
          </button>
          <p id="crossword-check-help" className="text-white/60 text-xs text-center">
            {full
              ? 'Every square is filled. Check Solution ends the puzzle.'
              : `${plural(empties, 'square is', 'squares are')} still empty. Fill every square, then press Check Solution (it ends the puzzle).`}
          </p>
        </div>
      )}
    </div>
  )
}
