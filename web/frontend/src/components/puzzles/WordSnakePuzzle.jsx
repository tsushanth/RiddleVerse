import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import PuzzleTimer from './PuzzleTimer'
import { ModeToggle, WordList } from './WordSnakeList'
import {
  preparePuzzle, defaultTimer, resolveMode, saveMode, MODE_SHOW,
  pressCell, enterCell, releaseGesture, checkSelection, nextCells, spell,
  nextHintWord, startCellFor,
} from './wordSnakeLogic'
import { BADGE_TONE, cellState, cellTone } from './wordGridTones'

// Found words get a fill plus their list number in the corner, so a found word is never marked by colour alone.
// Cell colours are shared with Word Search (wordGridTones.js).

const cellKey = (r, c) => `${r},${c}`

export default function WordSnakePuzzle({ puzzle, onAnswer }) {
  const { grid, words, difficulty } = useMemo(() => preparePuzzle(puzzle), [puzzle])
  const rows = grid.length
  const cols = grid[0]?.length || 0

  const [selectedCells, setSelectedCells] = useState([])
  const [foundWords, setFoundWords] = useState([])
  const [foundPaths, setFoundPaths] = useState([]) // { word, keys, idx }
  const [status, setStatus] = useState(null) // { kind: 'found' | 'wrong', text }
  const [done, setDone] = useState(false)
  const [mode, setMode] = useState(() => resolveMode(difficulty))
  const [hintWord, setHintWord] = useState(null)

  // Latest values for the pointer handlers, which fire between renders.
  const selRef = useRef([])
  const foundRef = useRef([])
  const gesture = useRef({ active: false, moved: false, tapUndo: false })
  const timers = useRef([])
  const lastPress = useRef(-Infinity) // time of the last pointer press, to skip the click that follows it

  const showWords = mode === MODE_SHOW

  const updateSel = (sel) => { selRef.current = sel; setSelectedCells(sel) }

  useEffect(() => {
    updateSel([])
    foundRef.current = []
    setFoundWords([])
    setFoundPaths([])
    setStatus(null)
    setDone(false)
    setHintWord(null)
    setMode(resolveMode(difficulty)) // a saved choice wins, otherwise Easy shows the words and the others do not
    gesture.current = { active: false, moved: false, tapUndo: false }
  }, [puzzle.puzzleId, difficulty])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)) }

  const changeMode = (next) => {
    setMode(next)
    saveMode(next)
  }

  const recordFound = (word, cells) => {
    const idx = words.findIndex((w) => w.word === word)
    const next = [...foundRef.current, word]
    foundRef.current = next
    setFoundWords(next)
    setFoundPaths((prev) => [...prev, { word, keys: cells.map((c) => cellKey(c.row, c.col)), idx }])
    setStatus({ kind: 'found', text: `Found ${word}` })
    setHintWord((h) => (h === word ? null : h))
    updateSel([])
    if (next.length === words.length) {
      setDone(true)
      later(() => onAnswer(true, next.join(', ')), 800)
    }
  }

  const evaluate = (sel, how) => {
    const res = checkSelection(grid, sel, words, foundRef.current, how)
    if (res.status === 'found') recordFound(res.word, sel)
    else if (res.status === 'wrong') { setStatus({ kind: 'wrong', text: 'Not one of the words. Try again.' }); updateSel([]) }
    else if (res.status === 'clear') updateSel([])
  }

  const finish = () => {
    const g = gesture.current
    if (!g.active) return
    g.active = false
    const r = releaseGesture(selRef.current, g)
    updateSel(r.sel)
    if (r.check !== 'none' && r.sel.length > 0) evaluate(r.sel, r.check)
  }
  const finishRef = useRef(finish)
  finishRef.current = finish

  // A release outside the grid still ends the gesture.
  useEffect(() => {
    const end = () => finishRef.current()
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
  }, [])

  const handlePointerDown = (e, row, col) => {
    if (done || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    lastPress.current = performance.now()
    const r = pressCell(selRef.current, { row, col })
    gesture.current = { active: true, moved: false, tapUndo: r.tapUndo }
    setStatus(null)
    updateSel(r.sel)
  }

  const handlePointerMove = (e) => {
    if (!gesture.current.active || done) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-row][data-col]')
    if (!el) return
    const cell = { row: Number(el.dataset.row), col: Number(el.dataset.col) }
    const next = enterCell(selRef.current, cell)
    if (next !== selRef.current) { gesture.current.moved = true; updateSel(next) }
  }

  // Keyboard: Enter or Space on a letter acts as a tap. A pointer press is already handled by the pointer events, and the
  // click that follows it is skipped: a touch tap's click can arrive with detail 0, which used to undo the tap.
  const handleClick = (e, row, col) => {
    if (e.detail !== 0 || done || (e.pointerType && e.pointerType !== '') || performance.now() - lastPress.current < 1000) return
    const r = pressCell(selRef.current, { row, col })
    const rel = releaseGesture(r.sel, { moved: false, tapUndo: r.tapUndo })
    setStatus(null)
    updateSel(rel.sel)
    if (rel.check !== 'none' && rel.sel.length > 0) evaluate(rel.sel, rel.check)
  }

  const handleHint = () => {
    if (done) return
    setHintWord(nextHintWord(words, foundRef.current, hintWord))
  }

  const hintCell = useMemo(() => {
    const w = words.find((x) => x.word === hintWord)
    return w ? startCellFor(grid, w) : null
  }, [hintWord, words, grid])

  const candidates = useMemo(() => nextCells(selectedCells, rows, cols), [selectedCells, rows, cols])

  // Time up: unchanged scoring rule (finding any word counts), but the handler keeps one identity so the countdown is not restarted on every re-render.
  const handleTimeUp = useCallback(() => {
    setDone(true)
    onAnswer(foundRef.current.length > 0, foundRef.current.join(', '))
  }, [onAnswer])

  const foundIdxAt = (r, c) => {
    const key = cellKey(r, c)
    return foundPaths.find((fp) => fp.keys.includes(key))
  }

  const statusText = selectedCells.length > 0
    ? `Spelling: ${spell(grid, selectedCells)}`
    : status?.kind === 'found' ? `✓ ${status.text}`
    : status?.kind === 'wrong' ? `✗ ${status.text}`
    : 'Drag or tap touching letters to spell a word.'

  const maxWidth = cols * 52 + (cols - 1) * 4

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={puzzle.timer || defaultTimer(difficulty)} onTimeUp={handleTimeUp} paused={done} />

      {/* Grid */}
      <div className="flex justify-center">
        <div
          className="grid gap-1 w-full select-none"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, maxWidth, touchAction: 'none' }}
          onPointerMove={handlePointerMove}
          role="group"
          aria-label={`Word Snake grid, ${rows} by ${cols}`}
          data-testid="wordsnake-grid"
        >
          {grid.map((row, r) =>
            row.map((letter, c) => {
              const here = { row: r, col: c }
              const selIdx = selectedCells.findIndex((s) => s.row === r && s.col === c)
              const fp = foundIdxAt(r, c)
              const isHint = hintCell && hintCell.row === r && hintCell.col === c
              const isCandidate = candidates.some((n) => n.row === r && n.col === c)
              const state = cellState({ selected: selIdx >= 0, found: !!fp, hint: isHint })
              const badge = BADGE_TONE[state]
              return (
                <button
                  type="button"
                  key={cellKey(r, c)}
                  data-row={r}
                  data-col={c}
                  data-selected={selIdx >= 0 ? 'true' : undefined}
                  data-found={fp ? 'true' : undefined}
                  data-hint={isHint ? 'true' : undefined}
                  aria-label={`Row ${r + 1}, column ${c + 1}, ${letter}${selIdx >= 0 ? `, selected ${selIdx + 1}` : ''}${fp ? ', part of a found word' : ''}${isHint ? ', a word starts here' : ''}`}
                  aria-pressed={selIdx >= 0}
                  onPointerDown={(e) => handlePointerDown(e, r, c)}
                  onClick={(e) => handleClick(e, r, c)}
                  className={`relative aspect-square min-w-0 rounded-lg flex items-center justify-center text-xl font-bold cursor-pointer transition-colors border ${cellTone(state, isCandidate)}`}
                >
                  {letter}
                  {selIdx >= 0 && <span aria-hidden="true" className={`absolute top-0.5 left-1 text-[10px] leading-none font-bold ${badge}`}>{selIdx + 1}</span>}
                  {selIdx < 0 && fp && <span aria-hidden="true" className={`absolute top-0.5 left-1 text-[10px] leading-none font-bold ${badge}`}>{fp.idx + 1}</span>}
                  {isHint && selIdx < 0 && <span aria-hidden="true" className={`absolute bottom-0.5 right-1 text-[10px] leading-none font-bold ${badge}`}>{'▶'}</span>}
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* One status line (what you are spelling, or the result) with its two helpers */}
      <div className="flex items-center gap-2 min-h-[44px]">
        <p
          role="status"
          aria-live="polite"
          className={`flex-1 min-w-0 text-sm font-semibold leading-snug ${
            selectedCells.length === 0 && status?.kind === 'found' ? 'text-green-300' : selectedCells.length === 0 && status?.kind === 'wrong' ? 'text-red-300' : selectedCells.length > 0 ? 'text-white' : 'text-white/60'
          }`}
        >
          {statusText}
        </p>
        <button
          type="button"
          onClick={() => { updateSel([]); setStatus(null) }}
          disabled={selectedCells.length === 0}
          className="min-h-[44px] px-3 rounded-lg border border-white/30 text-sm font-semibold text-white disabled:opacity-40"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={handleHint}
          aria-label="Hint: mark where a word starts"
          disabled={done || foundWords.length === words.length}
          className="min-h-[44px] px-3 rounded-lg border border-yellow-300/70 text-sm font-semibold text-yellow-100 disabled:opacity-40"
        >
          {'💡'} Hint
        </button>
      </div>

      {/* Words to find */}
      <section aria-label="Words to find" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-white/70 text-xs uppercase tracking-widest font-semibold">Words to find</h2>
          <span className="text-white/70 text-xs font-semibold" data-testid="wordsnake-count">{foundWords.length} of {words.length} found</span>
        </div>
        <ModeToggle mode={mode} onChange={changeMode} />
        <WordList words={words} foundWords={foundWords} showWords={showWords} hintWord={hintWord} />
      </section>
    </div>
  )
}
