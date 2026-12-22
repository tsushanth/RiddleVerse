import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import PuzzleTimer from './PuzzleTimer'
import { normalizeWordSearch } from './wordSearchData'
import { PuzzleDataProblem } from './PuzzleFallback'
import { pressCell, dragTo, releaseGesture, checkSelection, nextCells, spell } from './wordSearchLogic'
import { BADGE_TONE, cellState, cellTone } from './wordGridTones'

// Plays like Word Snake (drag, or tap letters one at a time; tap the last letter to take it back), with the selection
// held to a straight line, and the same cell colours (wordGridTones.js).

const cellKey = (r, c) => `${r},${c}`

export default function WordSearchPuzzle({ puzzle, onAnswer }) {
  // Reads every known payload shape (see wordSearchData.js); null when the puzzle cannot be played.
  const data = useMemo(() => normalizeWordSearch(puzzle?.question), [puzzle?.question])
  const grid = data?.grid || []
  const wordsToFind = data?.words || []
  const rows = grid.length
  const cols = grid[0]?.length || 0

  const [selectedCells, setSelectedCells] = useState([])
  const [found, setFound] = useState([])
  const [foundPaths, setFoundPaths] = useState([]) // { word, keys, idx }
  const [status, setStatus] = useState(null) // { kind: 'found' | 'wrong', text }
  const [done, setDone] = useState(false)

  const selRef = useRef([])
  const foundRef = useRef([])
  const gesture = useRef({ active: false, moved: false, tapUndo: false, origin: null })
  const timers = useRef([])
  const lastPress = useRef(-Infinity) // time of the last pointer press, to skip the click that follows it

  const updateSel = (sel) => { selRef.current = sel; setSelectedCells(sel) }

  useEffect(() => {
    updateSel([])
    foundRef.current = []
    setFound([])
    setFoundPaths([])
    setStatus(null)
    setDone(false)
    gesture.current = { active: false, moved: false, tapUndo: false, origin: null }
  }, [puzzle?.puzzleId, puzzle?.question])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const recordFound = (word, cells) => {
    const idx = wordsToFind.indexOf(word)
    const next = [...foundRef.current, word]
    foundRef.current = next
    setFound(next)
    setFoundPaths((prev) => [...prev, { word, keys: cells.map((c) => cellKey(c.row, c.col)), idx }])
    setStatus({ kind: 'found', text: `Found ${word}` })
    updateSel([])
    if (next.length === wordsToFind.length) {
      setDone(true)
      timers.current.push(setTimeout(() => onAnswer(true, 'all-found'), 800))
    }
  }

  const evaluate = (sel, how) => {
    const res = checkSelection(grid, sel, wordsToFind, foundRef.current, how)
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
    const cell = { row, col }
    const r = pressCell(selRef.current, cell, rows, cols)
    gesture.current = { active: true, moved: false, tapUndo: r.tapUndo, origin: cell }
    setStatus(null)
    updateSel(r.sel)
  }

  const handlePointerMove = (e) => {
    const g = gesture.current
    if (!g.active || done) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-row][data-col]')
    if (!el) return
    const cell = { row: Number(el.dataset.row), col: Number(el.dataset.col) }
    if (!g.moved && cell.row === g.origin.row && cell.col === g.origin.col) return
    g.moved = true
    const next = dragTo(g.origin, cell, rows, cols)
    const cur = selRef.current
    const same = next.length === cur.length && next.every((c, i) => c.row === cur[i].row && c.col === cur[i].col)
    if (!same) updateSel(next)
  }

  // Keyboard: Enter or Space on a letter acts as a tap. A pointer press is already handled by the pointer events, and the
  // click that follows it is skipped: a touch tap's click can arrive with detail 0, which used to undo the tap.
  const handleClick = (e, row, col) => {
    if (e.detail !== 0 || done || (e.pointerType && e.pointerType !== '') || performance.now() - lastPress.current < 1000) return
    const r = pressCell(selRef.current, { row, col }, rows, cols)
    const rel = releaseGesture(r.sel, { moved: false, tapUndo: r.tapUndo })
    setStatus(null)
    updateSel(rel.sel)
    if (rel.check !== 'none' && rel.sel.length > 0) evaluate(rel.sel, rel.check)
  }

  const handleTimeUp = useCallback(() => {
    if (wordsToFind.length > 0 && foundRef.current.length === wordsToFind.length) return
    setDone(true)
    onAnswer(foundRef.current.length > 0, foundRef.current.join(','))
  }, [onAnswer, wordsToFind.length])

  const candidates = useMemo(() => nextCells(selectedCells, rows, cols), [selectedCells, rows, cols])

  if (!data) {
    return <PuzzleDataProblem puzzleType="wordsearch" puzzle={puzzle} detail="unreadable word search data" />
  }

  const foundAt = (r, c) => {
    const key = cellKey(r, c)
    return foundPaths.find((fp) => fp.keys.includes(key))
  }

  const statusText = selectedCells.length > 0
    ? `Spelling: ${spell(grid, selectedCells)}`
    : status?.kind === 'found' ? `✓ ${status.text}`
    : status?.kind === 'wrong' ? `✗ ${status.text}`
    : 'Drag along a line, or tap letters one by one.'

  // Big grids (15 by 15) shrink to fit a phone; their corner numbers only show where the cells are large enough.
  const big = cols > 10
  const gap = big ? 2 : 4
  const maxWidth = cols * (big ? 40 : 52) + (cols - 1) * gap
  const letterSize = big ? 'text-sm sm:text-lg' : 'text-xl'
  const badgeVis = big ? 'hidden sm:block' : ''

  return (
    <div className="space-y-3">
      <PuzzleTimer timerStr={puzzle.timer || '3:00'} onTimeUp={handleTimeUp} paused={done} />

      <div className="flex justify-center">
        <div
          className="grid w-full select-none"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap, maxWidth, touchAction: 'none' }}
          onPointerMove={handlePointerMove}
          role="group"
          aria-label={`Word search grid, ${rows} by ${cols}`}
          data-testid="wordsearch-grid"
        >
          {grid.map((row, r) =>
            row.map((letter, c) => {
              const selIdx = selectedCells.findIndex((s) => s.row === r && s.col === c)
              const fp = foundAt(r, c)
              const isCandidate = candidates.some((n) => n.row === r && n.col === c)
              const state = cellState({ selected: selIdx >= 0, found: !!fp, hint: false })
              const badge = BADGE_TONE[state]
              return (
                <button
                  type="button"
                  key={cellKey(r, c)}
                  data-row={r}
                  data-col={c}
                  data-selected={selIdx >= 0 ? 'true' : undefined}
                  data-found={fp ? 'true' : undefined}
                  aria-label={`Row ${r + 1}, column ${c + 1}, ${letter}${selIdx >= 0 ? `, selected ${selIdx + 1}` : ''}${fp ? ', part of a found word' : ''}`}
                  aria-pressed={selIdx >= 0}
                  onPointerDown={(e) => handlePointerDown(e, r, c)}
                  onClick={(e) => handleClick(e, r, c)}
                  className={`relative aspect-square min-w-0 ${big ? 'rounded' : 'rounded-lg'} flex items-center justify-center ${letterSize} font-bold cursor-pointer transition-colors border ${cellTone(state, isCandidate)}`}
                >
                  {letter}
                  {selIdx >= 0 && <span aria-hidden="true" className={`${badgeVis} absolute top-0.5 left-1 text-[10px] leading-none font-bold ${badge}`}>{selIdx + 1}</span>}
                  {selIdx < 0 && fp && <span aria-hidden="true" className={`${badgeVis} absolute top-0.5 left-1 text-[10px] leading-none font-bold ${badge}`}>{fp.idx + 1}</span>}
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* One status line (what you are spelling, or the result) and Clear, as in Word Snake */}
      <div className="flex items-center gap-2 min-h-[44px]">
        <p
          role="status"
          aria-live="polite"
          className={`flex-1 min-w-0 text-sm font-semibold leading-snug ${
            selectedCells.length === 0 && status?.kind === 'found' ? 'text-green-300' : selectedCells.length === 0 && status?.kind === 'wrong' ? 'text-red-300' : selectedCells.length > 0 ? 'text-white' : 'text-white/70'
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
      </div>

      {/* Words to find: numbered to match the corner numbers on found letters */}
      <section aria-label="Words to find" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-white/70 text-xs uppercase tracking-widest font-semibold">Find {wordsToFind.length} words</h2>
          <span className="text-white/70 text-xs font-semibold" data-testid="wordsearch-count">{found.length} of {wordsToFind.length} found</span>
        </div>
        <ul className="flex flex-wrap gap-2" data-testid="wordsearch-list">
          {wordsToFind.map((word, i) => {
            const isFound = found.includes(word)
            return (
              <li
                key={word}
                data-word={word}
                data-found={isFound ? 'true' : 'false'}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm font-bold tracking-wide ${
                  isFound ? 'bg-green-500/15 border-green-400/40 text-green-200' : 'bg-white/5 border-white/10 text-white'
                }`}
              >
                <span aria-hidden="true" className="text-xs text-white/70">{isFound ? '✓' : i + 1}</span>
                <span className={isFound ? 'line-through decoration-2' : ''}>{word}</span>
                {isFound && <span className="sr-only"> (found)</span>}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
