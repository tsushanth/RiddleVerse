import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PIPE } from './tutorialData'
import { pauseForTutorial } from '../../utils/tutorialPause.js'
import { boardAt, tapList, tapResult, canAdvance, targetAt, lookCells, isLastStep, builtWord, okText, progressOf } from './tutorialLogic'
import { Pointer } from './GuidedParts.jsx'

const CAGE_LINE = '3px solid rgba(255,255,255,0.95)'
const THIN_LINE = '1px solid rgba(255,255,255,0.10)'
const CAGE_TINTS = ['rgba(167,139,250,0.30)', 'rgba(56,189,248,0.28)', 'rgba(251,191,36,0.26)', 'rgba(244,114,182,0.28)', 'rgba(52,211,153,0.26)', 'rgba(251,146,60,0.28)']
// Linkup group colours: easiest to hardest.
const GROUP_COLORS = { g1: ['#F5C542', '#3B2A00'], g2: ['#6BCF8A', '#0B3B2B'], g3: ['#6AA7FF', '#0B1F4A'], g4: ['#B27DFF', '#fff'] }
const FOCUS = 'ring-4 ring-yellow-300 motion-safe:animate-pulse'
// Tones used by the word, slide and ladder boards: [background, text colour].
const TONES = {
  right: ['#2DC98E', '#fff'], home: ['#2DC98E', '#fff'], near: ['#F5C542', '#3B2A00'], miss: ['#4B4A5E', '#fff'],
  tile: ['#6C4CF1', '#fff'], gap: ['rgba(255,255,255,0.05)', '#fff'], typed: ['rgba(255,255,255,0.28)', '#fff'],
  clue: ['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.55)'], action: ['#8B5CF6', '#fff'], sel: ['#E08A00', '#fff'],
  // Tile Merge numbers, Safe Sweep squares, Pixel Logic, Piece Pack and Crate Shift
  n2: ['#EEE4DA', '#3B2A00'], n4: ['#EDE0C8', '#3B2A00'], n8: ['#F2B179', '#fff'], n16: ['#F59563', '#fff'], n32: ['#F67C5F', '#fff'],
  hid: ['#4B3FA8', '#fff'], open: ['rgba(255,255,255,0.16)', '#fff'], flag: ['#F59E0B', '#fff'],
  fill: ['#2DC98E', '#fff'], nclue: ['transparent', '#FDE68A'], blk: ['#8B5CF6', '#fff'],
  slot: ['rgba(255,255,255,0.10)', '#fff'], void: ['transparent', 'transparent'], key: ['rgba(255,255,255,0.18)', '#fff'], hit: ['#2DC98E', '#fff'],
  bal: ['transparent', '#F87171'], fb: ['rgba(255,255,255,0.06)', '#fff'], lbl: ['transparent', 'rgba(255,255,255,0.7)'], star: ['transparent', '#FDE047'],
  status: ['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.85)'], peg: ['transparent', 'rgba(255,255,255,0.35)'], d1: ['#F5C542', '#3B2A00'], d2: ['#6AA7FF', '#0B1F4A'],
  t0: ['#E53935', '#fff'], t1: ['#1E88E5', '#fff'], pipe: ['rgba(255,255,255,0.14)', '#fff'], pwr: ['#F5C542', '#3B2A00'], src: ['#38BDF8', '#06283D'],
  lamp: ['rgba(255,255,255,0.14)', '#FDE68A'], lampon: ['#F5C542', '#3B2A00'],
  c0: ['#e53935', '#fff'], c1: ['#1e88e5', '#fff'], c2: ['#43a047', '#fff'], c3: ['#fdd835', '#3B2A00'], c4: ['#8e24aa', '#fff'], c5: ['#fb8c00', '#3B2A00'],
  lit: ['#FACC15', '#3B2A00'], pick: ['#22D3EE', '#06283D'], ok: ['#2DC98E', '#fff'], bad: ['#F87171', '#3B0A0A'],
  wall: ['#2A2742', '#9d97c9'], crate: ['#C98A3D', '#fff'], done: ['#2DC98E', '#fff'], goal: ['rgba(255,255,255,0.10)', '#FDE68A'], player: ['#38BDF8', '#06283D'],
}
// Spoken description for squares whose meaning is their colour or symbol.
const ARIA_TONE = { lit: 'highlighted square', pick: 'chosen', ok: 'correct', bad: 'wrong', void: 'blank', bal: 'balloon', slot: 'empty letter slot', peg: 'peg', d1: 'small disc', d2: 'big disc', t0: 'red liquid', t1: 'blue liquid', hit: 'in the word', hid: 'hidden', flag: 'flagged', fill: 'filled', blk: 'filled', wall: 'wall', goal: 'target ring', crate: 'crate', done: 'crate on target', player: 'player' }
// Feedback tiles carry a mark as well as a colour when the tutorial board asks for it (`marks: true`), as the real Word Guess tiles do.
const MARKS = { right: '\u2713', near: '~', miss: '\u00d7' }
const FEEDBACK = { right: 'green', near: 'yellow', miss: 'grey' }
const COLOUR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange']
// Which sides a pipe glyph is open to, for the spoken label.
const PIPE_SIDES = { '\u2579': 'north', '\u257A': 'east', '\u257B': 'south', '\u2578': 'west', '\u2517': 'north and east', '\u250F': 'east and south', '\u2513': 'south and west', '\u251B': 'north and west', '\u2503': 'north and south', '\u2501': 'east and west' }
const PIPE_TONES = ['pipe', 'pwr', 'src', 'lamp', 'lampon']

// Pipe masks: 1 north, 2 east, 4 south, 8 west. The glyph in the data tells which sides are open.
const GLYPH_MASK = Object.fromEntries(Object.entries(PIPE).map(([m, g]) => [g, Number(m)]))
function PipeArt({ mask, tone }) {
  const arms = [[1, 50, 0], [2, 100, 50], [4, 50, 100], [8, 0, 50]].filter(([bit]) => mask & bit)
  const lamp = tone === 'lamp' || tone === 'lampon'
  return (
    <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden="true" focusable="false">
      {arms.map(([bit, x, y]) => <line key={bit} x1="50" y1="50" x2={x} y2={y} stroke="currentColor" strokeWidth="16" strokeLinecap="butt" />)}
      <circle cx="50" cy="50" r={lamp || tone === 'src' ? 20 : 11} fill={lamp ? (tone === 'lampon' ? '#fff7cc' : 'none') : 'currentColor'} stroke="currentColor" strokeWidth={lamp ? 6 : 0} />
    </svg>
  )
}

function ariaFor(board, i, interactive) {
  const c = board.cells[i]
  const r = Math.floor(i / board.cols) + 1
  const col = (i % board.cols) + 1
  const pos = i < board.rows * board.cols ? `Row ${r} column ${col}` : 'Control'
  let what = ''
  if (board.kind === 'lights') what = c.tone === 'on' ? ', light on' : ', light off'
  else if (board.kind === 'hive') what = `, letter ${c.v}${c.tone === 'center' || c.tone === 'selc' ? ', centre letter' : ''}`
  else if (/^c[0-5]$/.test(c.tone || '')) what = `, ${COLOUR_NAMES[Number(c.tone[1])]}`
  else if (PIPE_TONES.includes(c.tone) && PIPE_SIDES[c.v]) what = `, ${c.tone === 'src' ? 'power source' : c.tone.startsWith('lamp') ? `lamp, ${c.tone === 'lampon' ? 'lit' : 'dark'}` : 'pipe'}, open to ${PIPE_SIDES[c.v]}${c.tone === 'pwr' ? ', powered' : ''}`
  else if (ARIA_TONE[c.tone] && !(c.tone === 'hit' && c.v)) what = `, ${ARIA_TONE[c.tone]}`
  else if (c.tone === 'hit') what = `, ${c.v}, in the word`
  else if (c.v) what = `, ${c.v}${FEEDBACK[c.tone] ? `, ${FEEDBACK[c.tone]}` : ''}`
  else what = c.tone === 'gap' ? ', empty space' : ', empty'
  return `${pos}${what}${c.label ? `, cage ${c.label}` : ''}${interactive ? ', tap here' : ''}`
}

function gridCellStyle(board, i, cageIds) {
  const { rows, cols, kind } = board
  const c = board.cells[i]
  const r = Math.floor(i / cols), col = i % cols
  const base = { minHeight: cols > 5 ? 32 : 56, aspectRatio: '1 / 1' }
  if (kind === 'lights') {
    return { ...base, background: c.tone === 'on' ? '#FFB020' : '#3A3463', color: c.tone === 'on' ? '#3B2A00' : '#9d97c9', borderRadius: 12 }
  }
  if (kind === 'trail') {
    const style = { ...base, color: '#fff', borderRadius: 4, background: c.tone === 'head' ? '#2DC98E' : c.tone === 'path' ? 'rgba(45,201,142,0.45)' : 'rgba(255,255,255,0.10)' }
    const wall = (j) => (board.walls || []).some(([a, b]) => (a === i && b === j) || (a === j && b === i))
    const WALL = '6px solid #F87171'
    if (col < cols - 1 && wall(i + 1)) style.borderRight = WALL
    if (col > 0 && wall(i - 1)) style.borderLeft = WALL
    if (r < rows - 1 && wall(i + cols)) style.borderBottom = WALL
    if (r > 0 && wall(i - cols)) style.borderTop = WALL
    return style
  }
  const isExtra = i >= rows * cols
  if (TONES[c.tone] && kind !== 'cages') {
    const [bg, fg] = TONES[c.tone]
    return { ...base, background: bg, color: fg, borderRadius: 8, ...(isExtra ? { aspectRatio: 'auto', minHeight: 44, fontSize: 16 } : null), ...(c.tone === 'clue' ? { outline: '2px dashed rgba(255,255,255,0.35)', outlineOffset: -2 } : null) }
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
    else if (c.tone === 'new') style.background = 'rgba(45,201,142,0.45)'
  }
  return style
}

// Seven hexagons in rows of 2, 3 and 2; cell 3 is the centre.
function HiveBoard({ board, focus, pending, onCell }) {
  const rows = [[0, 1], [2, 3, 4], [5, 6]]
  const hexStyle = (c) => {
    const centre = c.tone === 'center' || c.tone === 'selc'
    const selected = c.tone === 'sel' || c.tone === 'selc'
    const bg = c.tone === 'selc' ? '#E08A00' : centre ? '#FFB020' : selected ? '#8B5CF6' : 'rgba(255,255,255,0.18)'
    return { width: 78, height: 88, background: bg, color: centre ? '#3B2A00' : '#fff', clipPath: 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)' }
  }
  return (
    <div className="flex flex-col items-center py-1" role="group" aria-label="Sample hive">
      {rows.map((row, ri) => (
        <div key={ri} className="flex gap-1" style={{ marginTop: ri ? -18 : 0 }}>
          {row.map((i) => {
            const isFocus = focus.includes(i)
            return (
              <span key={i} className={isFocus ? 'motion-safe:animate-pulse' : ''} style={{ filter: isFocus ? 'drop-shadow(0 0 7px #fde047)' : undefined }}>
                <button
                  type="button" disabled={!pending} onClick={() => onCell(i)}
                  aria-label={ariaFor(board, i, pending && isFocus)}
                  className="flex items-center justify-center text-2xl font-extrabold focus:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors duration-150"
                  style={hexStyle(board.cells[i])}
                >
                  <span aria-hidden="true">{board.cells[i].v}</span>
                </button>
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function WordsBoard({ board, focus, pending, onCell }) {
  const n = board.rows * board.cols
  const style = (c) => {
    if (GROUP_COLORS[c.tone]) return { background: GROUP_COLORS[c.tone][0], color: GROUP_COLORS[c.tone][1] }
    if (c.tone === 'sel') return { background: 'rgba(255,255,255,0.42)', color: '#fff' }
    if (c.tone === 'action') return { background: '#8B5CF6', color: '#fff' }
    return { background: 'rgba(255,255,255,0.12)', color: '#fff' }
  }
  return (
    <div className="mx-auto w-full max-w-[340px] rounded-2xl bg-black/25 p-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${board.cols || 4}, minmax(0, 1fr))` }} role="group" aria-label="Sample word grid">
      {board.cells.map((c, i) => {
        const isFocus = focus.includes(i)
        return (
          <button
            key={i} type="button" disabled={!pending} onClick={() => onCell(i)}
            aria-label={i < n ? `${board.noun || 'Word'} ${c.v}${c.tone && GROUP_COLORS[c.tone] ? ', solved' : c.tone === 'sel' ? ', selected' : ''}${isFocus && pending ? ', tap here' : ''}` : `Submit${isFocus && pending ? ', tap here' : ''}`}
            className={`rounded-lg font-extrabold text-[11px] sm:text-xs uppercase tracking-tight px-0.5 min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors duration-150 ${i >= n ? 'text-sm' : ''} ${isFocus ? FOCUS : ''}`}
            style={i >= n ? { ...style(c), gridColumn: '1 / -1' } : style(c)}
          >
            <span aria-hidden="true">{c.v}</span>
          </button>
        )
      })}
    </div>
  )
}

// A question with answers to tap or a box to type in: the look of the quiz, maths and memory games. Cell tones:
// '' idle, 'right' / 'wrong' (a mark and a colour), 'dim', 'field' (empty box, `hint` is its placeholder), 'typed', 'action'.
const QUIZ_TONES = {
  '': 'bg-white/10 border-white/25', right: 'bg-green-500/30 border-green-400 text-green-200', wrong: 'bg-red-500/30 border-red-400 text-red-200',
  dim: 'bg-white/5 border-white/10 text-white/40', field: 'bg-white/5 border-dashed border-white/40', typed: 'bg-white/10 border-white/40 font-mono text-xl',
  action: 'bg-green-500 border-green-400 text-white justify-center',
}
const QUIZ_MARK = { right: 'correct', wrong: 'wrong' }
function QuizBoard({ board, focus, pending, onCell }) {
  const n = board.rows * board.cols
  return (
    <div className="mx-auto w-full max-w-[340px] rounded-2xl bg-black/25 p-3 space-y-3" role="group" aria-label="Sample question">
      {board.timer ? (
        <div className="flex items-center gap-2 text-xs text-white/70" role="img" aria-label={`Countdown timer, ${board.timer} left`}>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full w-2/3 rounded-full bg-green-500" /></span>
          <span className="font-mono font-semibold">{board.timer}</span>
        </div>
      ) : null}
      {board.caption ? <p className="text-xs font-semibold uppercase tracking-widest text-white/60">{board.caption}</p> : null}
      <p className={board.mono ? 'text-center font-mono text-2xl font-bold' : 'text-base font-medium leading-snug'} data-testid="tutorial-prompt">{board.prompt}</p>
      <div className="grid gap-2">
        {board.cells.map((c, i) => {
          const isFocus = focus.includes(i)
          const tone = QUIZ_TONES[c.tone] ? c.tone : ''
          const label = `${i < n && board.letters ? `Option ${String.fromCharCode(65 + i)}, ` : ''}${c.v || c.hint || 'empty'}${QUIZ_MARK[tone] ? `, ${QUIZ_MARK[tone]}` : ''}${tone === 'field' ? ', empty answer box' : ''}${isFocus && pending ? ', tap here' : ''}`
          return (
            <button
              key={i} type="button" disabled={!pending} onClick={() => onCell(i)} aria-label={label}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border-2 px-3 py-2 text-left font-semibold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${QUIZ_TONES[tone]} ${isFocus ? FOCUS : ''}`}
            >
              {board.letters && i < n ? <span aria-hidden="true" className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white/10 text-sm font-bold text-white/70">{String.fromCharCode(65 + i)}</span> : null}
              <span aria-hidden="true" className={c.v ? '' : 'text-white/50'}>{QUIZ_MARK[tone] ? (tone === 'right' ? '\u2713 ' : '\u2717 ') : ''}{c.v || c.hint}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function GridBoard({ board, focus, pending, onCell }) {
  const { rows, cols, kind, signsH, signsV } = board
  const withSigns = kind === 'signs'
  const cageIds = [...new Set(board.cells.map((c) => c.cage))]
  // Sign grids interleave a thin track for the sign between neighbouring cells.
  const colTracks = Array.from({ length: cols }, (_, c) => (c < cols - 1 && withSigns ? 'minmax(0, 1fr) 28px' : 'minmax(0, 1fr)')).join(' ')
  const rowTracks = Array.from({ length: rows }, (_, r) => (r < rows - 1 && withSigns ? 'auto 28px' : 'auto')).join(' ')
  const pos = (r, c) => ({ gridRow: withSigns ? r * 2 + 1 : r + 1, gridColumn: withSigns ? c * 2 + 1 : c + 1 })
  return (
    <div
      className={`mx-auto w-full max-w-[300px] rounded-2xl bg-black/25 p-2 grid ${kind === 'cages' || kind === 'trail' ? 'gap-0' : 'gap-0.5'}`}
      style={{ gridTemplateColumns: colTracks, gridTemplateRows: rowTracks }}
      role="group" aria-label="Sample board"
    >
      {board.cells.map((c, i) => {
        const r = Math.floor(i / cols), col = i % cols
        const isFocus = focus.includes(i)
        const interactive = pending && isFocus
        const glyph = kind === 'lights' ? (c.tone === 'on' ? '●' : '○') : c.v
        const glyphClass = c.tone === 'crown' ? 'text-3xl drop-shadow' : c.tone === 'x' ? 'text-2xl text-white/60' : cols > 5 ? 'text-sm' : c.tone === 'fb' ? 'text-xs tracking-tighter' : c.tone === 'nclue' ? 'text-xl' : PIPE_TONES.includes(c.tone) ? 'text-4xl' : ''
        const extra = i >= rows * cols
        const dot = kind === 'trail' && c.v
        return (
          <button
            key={i} type="button" disabled={!pending}
            onClick={() => onCell(i)}
            aria-label={ariaFor(board, i, interactive)}
            className={`relative flex items-center justify-center text-2xl font-extrabold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${isFocus ? FOCUS : ''}`}
            style={{ ...gridCellStyle(board, i, cageIds), ...pos(r, col), ...(extra ? { gridColumn: '1 / -1', gridRow: rows + 1 } : null) }}
          >
            {board.marks && MARKS[c.tone] ? <span aria-hidden="true" className="absolute right-1 top-0.5 text-[10px] font-bold">{MARKS[c.tone]}</span> : null}
            {c.label ? <span className="absolute left-1.5 top-1 text-[14px] font-extrabold leading-none text-white" aria-hidden="true">{c.label}</span> : null}
            {dot ? (
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-black/40 text-lg">{glyph}</span>
            ) : PIPE_TONES.includes(c.tone) && GLYPH_MASK[c.v] ? (
              <PipeArt mask={GLYPH_MASK[c.v]} tone={c.tone} />
            ) : (
              <span aria-hidden="true" className={glyphClass}>{glyph}</span>
            )}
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

export function Board(props) {
  const kind = props.board.kind
  if (kind === 'hive') return <HiveBoard {...props} />
  if (kind === 'words') return <WordsBoard {...props} />
  if (kind === 'quiz') return <QuizBoard {...props} />
  return <GridBoard {...props} />
}

/**
 * Guided sample-board tutorial. onClose(completed) is called when the player closes it:
 * completed is true only when the learner reached the last step.
 */
// A guided tutorial (practice board, one highlighted control at a time) has its own player; it loads on demand.
const GuidedPlayer = lazy(() => import('./GuidedPlayer'))
export default function TutorialPlayer({ tutorial, onClose }) {
  if (tutorial.guided) return <Suspense fallback={null}><GuidedPlayer tutorial={tutorial} onClose={onClose} /></Suspense>
  return <ClassicPlayer tutorial={tutorial} onClose={onClose} />
}

// Classes that dim the board's own buttons from outside, so no board component needs to know about the highlight rule:
// the one lit button keeps `data-lit`, kept-bright regions on an explaining step keep `data-bright`.
const DIM_WHEN_DOING = '[&_button:not([data-lit])]:opacity-70'
const DIM_WHEN_LOOKING = '[&_button:not([data-bright])]:opacity-40'

/**
 * The classic tutorial: a small example board, a step text and one highlighted control at a time.
 *  - a step that asks for a tap: the next cell to tap is lit (ring, pulse and a pointer label), every other cell is dimmed, Next is off
 *  - any other step: Next is lit ("Press Next"); cells named by `focus` stay bright, the rest is dimmed, nothing pulses
 * The board is an example: it is tagged as one, and only the lit cell counts (any other press shows a nudge).
 */
function ClassicPlayer({ tutorial, onClose }) {
  const [step, setStep] = useState(0)
  const [progress, setProgress] = useState(0)
  const [nudge, setNudge] = useState(false)
  const [spot, setSpot] = useState(null)
  const nextBtn = useRef(null)
  const boardBox = useRef(null)
  const s = tutorial.steps[step]
  const total = tapList(s).length
  const done = progressOf(s, progress)
  const board = boardAt(tutorial, step, progress)
  const pending = done < total
  const target = targetAt(tutorial, step, progress)
  const look = lookCells(tutorial, step, progress)
  const lit = pending ? [target.cell] : []
  const last = isLastStep(tutorial, step)
  const isWord = !!(s.taps && s.taps.word)
  const built = builtWord(tutorial, step, progress)
  const feedback = !pending && total ? okText(s) : undefined

  const dialog = useRef(null)
  // Mark the lit cell and the kept-bright cells on the board's own buttons (cells are rendered in index order) and place the pointer.
  useLayoutEffect(() => {
    const box = boardBox.current
    if (!box) return undefined
    const place = () => {
      const buttons = [...box.querySelectorAll('button')]
      buttons.forEach((b) => { b.removeAttribute('data-lit'); b.removeAttribute('data-bright') })
      look.forEach((i) => buttons[i]?.setAttribute('data-bright', '1'))
      const el = pending ? buttons[target.cell] : null
      if (!el) { setSpot(null); return }
      el.setAttribute('data-lit', '1')
      const a = box.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const next = { left: Math.round(r.left - a.left + r.width / 2), top: Math.round(r.top - a.top) }
      setSpot((old) => (old && old.left === next.left && old.top === next.top ? old : next))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  // Keyboard focus follows the highlight: the lit cell, or Next.
  useEffect(() => {
    const el = pending ? boardBox.current?.querySelectorAll('button')[target.cell] : nextBtn.current
    el?.focus({ preventScroll: true })
    if (pending) el?.scrollIntoView?.({ block: 'center' }) // the lit cell must be on screen, with room for its pointer above it
  }, [step, done]) // eslint-disable-line react-hooks/exhaustive-deps
  // While open, the game underneath is paused: its clocks stop and its reported duration leaves this time out.
  useEffect(() => pauseForTutorial(), [])
  // Keys belong to the tutorial while it is open. A capture listener on window runs before the games' own window and
  // document key handlers (arrow keys, letters, digits), so a keypress here can never move a crate or type into a guess.
  // Escape closes; Tab stays inside the dialog.
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.stopPropagation()
      if (e.key === 'Escape') { onClose(last); return }
      if (e.key !== 'Tab' || !dialog.current) return
      const items = [...dialog.current.querySelectorAll('button:not([disabled])')]
      if (!items.length) return
      const i = items.indexOf(document.activeElement)
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === -1 || i === items.length - 1 ? 0 : i + 1)
      e.preventDefault()
      items[next].focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, last])

  const go = (n) => { setStep(n); setProgress(0); setNudge(false) }
  const onCell = (i) => {
    const res = tapResult(tutorial, step, progress, i)
    if (res === 'done') { setProgress(done + 1); setNudge(false) }
    else if (res === 'wrong') setNudge(true)
  }
  const showMe = () => { setProgress(total); setNudge(false) }
  const btn = 'inline-flex items-center justify-center rounded-xl px-4 min-h-[44px] font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white'
  const ghost = `${btn} border border-white/30 bg-transparent text-white/90 hover:bg-white/10`
  const boardDim = pending ? DIM_WHEN_DOING : look.length ? DIM_WHEN_LOOKING : ''

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={`How to play ${tutorial.title}`}>
      <div ref={dialog} className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl bg-gray-900 border border-white/20 p-5 space-y-4 text-white" data-tutorial={tutorial.slug}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">How to play {tutorial.title}</h2>
          <button type="button" onClick={() => onClose(last)} className={`${ghost} !min-h-[36px] px-3`} aria-label="Close tutorial">Close</button>
        </div>
        {isWord ? (
          <div className="text-center text-2xl font-extrabold tracking-widest min-h-[36px]" aria-live="polite" data-testid="tutorial-word">
            {built || <span className="text-white/40 text-base font-semibold tracking-normal">Tap the letters to spell the word</span>}
          </div>
        ) : null}
        <div ref={boardBox} className="relative pt-9" data-testid="tutorial-board" data-mode={pending ? 'do' : 'read'}>
          <div className={`transition-opacity [&_button]:cursor-default [&_button]:transition-opacity ${boardDim}`}>
            <Board board={board} focus={lit} pending={pending} onCell={onCell} />
          </div>
          <p className="mt-2 text-center text-[11px] font-semibold uppercase tracking-wide text-white/60" data-testid="tutorial-example-tag">Example board: nothing here counts</p>
          {spot ? (
            <span aria-hidden="true" className="pointer-events-none absolute" style={{ left: spot.left, top: spot.top }} data-guided-target="cell">
              <Pointer>{target.label}</Pointer>
            </span>
          ) : null}
        </div>
        <div className="min-h-[96px] space-y-2" aria-live="polite">
          <p className="text-white/95 leading-snug" data-testid="tutorial-say">{s.say}</p>
          <p className="sr-only" data-testid="tutorial-now">Now: {target.label}</p>
          {feedback ? <p className="text-green-300 text-sm" data-testid="tutorial-ok">{feedback}</p> : null}
          {total > 1 && pending ? <p className="text-white/60 text-xs">Tap {done + 1} of {total}</p> : null}
          {nudge ? <p className="text-yellow-200 text-sm" role="status" data-testid="tutorial-nudge">That one is not lit. {target.label}, or press Show me.</p> : null}
        </div>
        <div className="flex items-center justify-between text-xs text-white/70" aria-label={`Step ${step + 1} of ${tutorial.steps.length}`}>
          <span>Step {step + 1} of {tutorial.steps.length}</span>
          <span className="flex gap-1" aria-hidden="true">
            {tutorial.steps.map((_, i) => <span key={i} className={`h-1.5 w-4 rounded-full ${i <= step ? 'bg-purple-400' : 'bg-white/20'}`} />)}
          </span>
        </div>
        <div className="flex gap-2 pt-8">
          <button type="button" className={ghost} disabled={step === 0} onClick={() => go(step - 1)}>Back</button>
          {pending ? <button type="button" className={ghost} onClick={showMe}>Show me</button> : null}
          <span className="relative flex flex-1">
            {target.kind === 'next' ? (
              <span className="pointer-events-none" data-guided-target="next">
                <span aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-2xl ring-4 ring-yellow-300 motion-safe:animate-pulse" />
                <Pointer>{target.label}</Pointer>
              </span>
            ) : null}
            <button
              type="button" ref={nextBtn} data-testid="tutorial-next"
              className={`${btn} relative flex-1 bg-purple-600 text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-40`}
              disabled={!canAdvance(tutorial, step, progress)}
              onClick={() => (last ? onClose(true) : go(step + 1))}
            >
              {last ? 'Play now' : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
