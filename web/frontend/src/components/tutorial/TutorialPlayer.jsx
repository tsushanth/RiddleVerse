import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { boardAt, tapResult, canAdvance, focusCells, isLastStep } from './tutorialLogic'

const CAGE_LINE = '3px solid rgba(255,255,255,0.95)'
const THIN_LINE = '1px solid rgba(255,255,255,0.10)'
const CAGE_TINTS = ['rgba(167,139,250,0.30)', 'rgba(56,189,248,0.28)', 'rgba(251,191,36,0.26)', 'rgba(244,114,182,0.28)', 'rgba(52,211,153,0.26)', 'rgba(251,146,60,0.28)']

function cellStyle(board, i, focused, interactive, cageIds) {
  const { rows, cols, kind } = board
  const c = board.cells[i]
  const r = Math.floor(i / cols), col = i % cols
  const base = { minHeight: 56, aspectRatio: '1 / 1', cursor: interactive ? 'pointer' : 'default' }
  if (kind === 'lights') {
    return { ...base, background: c.tone === 'on' ? '#FFB020' : '#3A3463', color: c.tone === 'on' ? '#3B2A00' : '#9d97c9', borderRadius: 12 }
  }
  const style = { ...base, background: c.tone === 'given' ? 'rgba(255,255,255,0.28)' : c.tone === 'new' ? 'rgba(45,201,142,0.35)' : 'rgba(255,255,255,0.10)', color: '#fff', borderRadius: 6 }
  if (kind === 'cages') {
    const same = (j) => board.cells[j] && board.cells[j].cage === c.cage
    style.borderTop = r === 0 || !same(i - cols) ? CAGE_LINE : THIN_LINE
    style.borderBottom = r === rows - 1 || !same(i + cols) ? CAGE_LINE : THIN_LINE
    style.borderLeft = col === 0 || !same(i - 1) ? CAGE_LINE : THIN_LINE
    style.borderRight = col === cols - 1 || !same(i + 1) ? CAGE_LINE : THIN_LINE
    style.borderRadius = 0
    if (c.tone !== 'given' && c.tone !== 'new') style.background = CAGE_TINTS[cageIds.indexOf(c.cage) % CAGE_TINTS.length]
    else style.background = c.tone === 'new' ? 'rgba(45,201,142,0.45)' : style.background
  }
  return style
}

function Board({ board, focus, pending, onCell }) {
  const { rows, cols, kind, signsH, signsV } = board
  const withSigns = kind === 'signs'
  const cageIds = [...new Set(board.cells.map((c) => c.cage))]
  // Sign grids interleave a thin track for the sign between neighbouring cells.
  const colTracks = Array.from({ length: cols }, (_, c) => (c < cols - 1 && withSigns ? '1fr 28px' : '1fr')).join(' ')
  const rowTracks = Array.from({ length: rows }, (_, r) => (r < rows - 1 && withSigns ? 'auto 28px' : 'auto')).join(' ')
  const pos = (r, c) => ({ gridRow: withSigns ? r * 2 + 1 : r + 1, gridColumn: withSigns ? c * 2 + 1 : c + 1 })
  return (
    <div
      className={`mx-auto w-full max-w-[300px] rounded-2xl bg-black/25 p-2 grid ${kind === 'cages' ? 'gap-0' : 'gap-0.5'}`}
      style={{ gridTemplateColumns: colTracks, gridTemplateRows: rowTracks }}
      role="group" aria-label="Sample board"
    >
      {board.cells.map((c, i) => {
        const r = Math.floor(i / cols), col = i % cols
        const isFocus = focus.includes(i)
        const interactive = pending && isFocus
        const glyph = kind === 'lights' ? (c.tone === 'on' ? '●' : '○') : c.v
        return (
          <button
            key={i} type="button" disabled={!pending}
            onClick={() => onCell(i)}
            aria-label={`Row ${r + 1} column ${col + 1}${kind === 'lights' ? (c.tone === 'on' ? ', light on' : ', light off') : c.v ? `, ${c.v}` : ', empty'}${c.label ? `, cage ${c.label}` : ''}${interactive ? ', tap here' : ''}`}
            className={`relative flex items-center justify-center text-2xl font-extrabold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${isFocus ? 'ring-4 ring-yellow-300 motion-safe:animate-pulse' : ''}`}
            style={{ ...cellStyle(board, i, isFocus, interactive, cageIds), ...pos(r, col) }}
          >
            {c.label ? <span className="absolute left-1.5 top-1 text-[14px] font-extrabold leading-none text-white" aria-hidden="true">{c.label}</span> : null}
            <span aria-hidden="true">{glyph}</span>
          </button>
        )
      })}
      {withSigns && signsH && signsH.map((row, r) => row.map((g, c) => (
        <span key={`h${r}-${c}`} aria-hidden="true" className="flex items-center justify-center text-lg font-bold text-yellow-200" style={{ gridRow: r * 2 + 1, gridColumn: c * 2 + 2 }}>{g}</span>
      )))}
      {withSigns && signsV && signsV.map((row, r) => row.map((g, c) => (
        <span key={`v${r}-${c}`} aria-hidden="true" className="flex items-center justify-center text-lg font-bold text-yellow-200" style={{ gridRow: r * 2 + 2, gridColumn: c * 2 + 1 }}>{g}</span>
      )))}
    </div>
  )
}

/**
 * Guided sample-board tutorial. onClose(completed) is called when the player closes it:
 * completed is true only when the learner reached the last step.
 */
export default function TutorialPlayer({ tutorial, onClose }) {
  const [step, setStep] = useState(0)
  const [tapped, setTapped] = useState(false)
  const [nudge, setNudge] = useState(false)
  const primary = useRef(null)
  const s = tutorial.steps[step]
  const board = boardAt(tutorial, step, tapped)
  const focus = focusCells(tutorial, step, tapped)
  const pending = !!s.tap && !tapped
  const last = isLastStep(tutorial, step)

  useEffect(() => { primary.current?.focus() }, [step])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(last) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, last])

  const go = (n) => { setStep(n); setTapped(false); setNudge(false) }
  const onCell = (i) => {
    const res = tapResult(tutorial, step, tapped, i)
    if (res === 'done') { setTapped(true); setNudge(false) }
    else if (res === 'wrong') setNudge(true)
  }
  const showMe = () => { setTapped(true); setNudge(false) }
  const btn = 'inline-flex items-center justify-center rounded-xl px-4 min-h-[44px] font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white'

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={`How to play ${tutorial.title}`}>
      <div className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl bg-gray-900 border border-white/20 p-5 space-y-4 text-white" data-tutorial={tutorial.slug}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">How to play {tutorial.title}</h2>
          <button type="button" onClick={() => onClose(last)} className={`${btn} !min-h-[36px] bg-white/10 hover:bg-white/20 px-3`} aria-label="Close tutorial">Close</button>
        </div>
        <Board board={board} focus={focus} pending={pending} onCell={onCell} />
        <div className="min-h-[96px] space-y-2" aria-live="polite">
          <p className="text-white/95 leading-snug" data-testid="tutorial-say">{s.say}</p>
          {tapped && s.tap.ok ? <p className="text-green-300 text-sm" data-testid="tutorial-ok">{s.tap.ok}</p> : null}
          {nudge ? <p className="text-yellow-200 text-sm" role="status">Tap the glowing cell to continue, or press Show me.</p> : null}
        </div>
        <div className="flex items-center justify-between text-xs text-white/70" aria-label={`Step ${step + 1} of ${tutorial.steps.length}`}>
          <span>Step {step + 1} of {tutorial.steps.length}</span>
          <span className="flex gap-1" aria-hidden="true">
            {tutorial.steps.map((_, i) => <span key={i} className={`h-1.5 w-4 rounded-full ${i <= step ? 'bg-purple-400' : 'bg-white/20'}`} />)}
          </span>
        </div>
        <div className="flex gap-2">
          <button type="button" className={`${btn} bg-white/10 hover:bg-white/20`} disabled={step === 0} onClick={() => go(step - 1)}>Back</button>
          {pending ? (
            <button type="button" ref={primary} className={`${btn} flex-1 bg-white/15 hover:bg-white/25`} onClick={showMe}>Show me</button>
          ) : null}
          <button
            type="button" ref={pending ? undefined : primary}
            className={`${btn} flex-1 bg-purple-500 hover:bg-purple-600 disabled:opacity-40 disabled:cursor-not-allowed`}
            disabled={!canAdvance(tutorial, step, tapped)}
            onClick={() => (last ? onClose(true) : go(step + 1))}
          >
            {last ? 'Play now' : 'Next'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
