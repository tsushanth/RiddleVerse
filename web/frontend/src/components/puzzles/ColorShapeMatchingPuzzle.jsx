import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { motion } from 'framer-motion'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField, shuffle } from './puzzleUtils'
import { SHAPES, THEMES, COLORS, COLOR_NAMES, CARD_FACE, currentTheme, saveTheme, symbolFor, cardLabel, boardFor, timerFor, fitBoard } from './colorShapeThemes'

const GAP = 6

function renderShape(shape, color, size = 40) {
  const s = size
  switch (shape) {
    case 'circle':
      return <div style={{ width: s, height: s, borderRadius: '50%', backgroundColor: color }} />
    case 'square':
      return <div style={{ width: s, height: s, borderRadius: 4, backgroundColor: color }} />
    case 'triangle':
      return (
        <div style={{ width: 0, height: 0, borderLeft: `${s/2}px solid transparent`, borderRight: `${s/2}px solid transparent`, borderBottom: `${s}px solid ${color}` }} />
      )
    case 'diamond':
      return <div style={{ width: s * 0.7, height: s * 0.7, backgroundColor: color, transform: 'rotate(45deg)', borderRadius: 3 }} />
    case 'star':
      return <div style={{ width: s, height: s, backgroundColor: color, clipPath: 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)' }} />
    case 'hexagon':
      return <div style={{ width: s, height: s, backgroundColor: color, clipPath: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)' }} />
    default:
      return <div style={{ width: s, height: s, borderRadius: '50%', backgroundColor: color }} />
  }
}

// Emoji themes: the card's colour is the ring and tinted disc, the symbol sits on top (emoji cannot be recoloured).
function renderSymbol(glyph, color, size) {
  return (
    <div
      style={{
        width: size, height: size, borderRadius: '50%', border: `${Math.max(3, Math.round(size / 14))}px solid ${color}`, backgroundColor: `${color}59`,
        display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
        fontSize: Math.round(size * 0.58), lineHeight: 1,
        fontFamily: '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif',
      }}
    >
      {glyph}
    </div>
  )
}

// The page passes its level (1..5); stored rows used labels. Every board is a full rectangle of pairs (boardFor).
function generatePuzzle(difficulty = 'medium') {
  const { cols, rows, pairs: pairCount } = boardFor(difficulty)

  // Generate pairs of color+shape combos
  const pairs = []
  const usedCombos = new Set()
  for (let i = 0; i < pairCount; i++) {
    let combo
    do {
      const colorIdx = Math.floor(Math.random() * COLORS.length)
      const shapeIdx = Math.floor(Math.random() * SHAPES.length)
      combo = `${colorIdx}-${shapeIdx}`
    } while (usedCombos.has(combo))
    usedCombos.add(combo)
    const [ci, si] = combo.split('-').map(Number)
    pairs.push({ color: COLORS[ci], colorName: COLOR_NAMES[ci], shape: SHAPES[si], id: i })
  }

  // Double them for matching pairs
  const cards = shuffle([...pairs, ...pairs].map((p, i) => ({ ...p, cardId: i })))

  return {
    puzzleId: `local-csm-${Date.now()}`,
    puzzleType: 'colorshapematching',
    question: JSON.stringify({ cols, rows, cards }),
    answer: String(pairCount),
    timer: timerFor(pairCount),
    difficulty,
  }
}

// A stored board's shape: cols x rows, or a legacy square gridSize; anything that does not tile the cards is re-laid
// as the nearest rectangle so no cell is left empty.
function boardShape(parsed, count) {
  let cols = Number(parsed?.cols) || Number(parsed?.gridSize) || 4
  let rows = Number(parsed?.rows) || Math.ceil(count / cols)
  if (cols * rows !== count && count > 0) {
    cols = Math.ceil(Math.sqrt(count))
    while (count % cols) cols++
    rows = count / cols
  }
  return cols >= rows ? { cols, rows } : { cols: rows, rows: cols }
}

export default function ColorShapeMatchingPuzzle({ puzzle, onAnswer }) {
  const [localPuzzle, setLocalPuzzle] = useState(null)
  const p = localPuzzle || puzzle

  const parsed = parseJsonField(p.question)
  const cards = parsed?.cards || []
  const board = boardShape(parsed, cards.length)

  const [flipped, setFlipped] = useState(new Set())
  const [matched, setMatched] = useState(new Set())
  const [first, setFirst] = useState(null)
  const [second, setSecond] = useState(null)
  const [moves, setMoves] = useState(0)
  const [done, setDone] = useState(false)
  const [locked, setLocked] = useState(false)
  const [theme, setTheme] = useState(() => currentTheme())
  const onThemeChange = (e) => setTheme(saveTheme(e.target.value))

  // Card size: the board fits the width of its box and the window height below its top (above the phone's bottom bar),
  // so the whole board is on screen without scrolling; on a tall screen it is turned (more rows than columns).
  const gridRef = useRef(null)
  const [room, setRoom] = useState({ width: 320, height: 320 })
  useLayoutEffect(() => {
    const el = gridRef.current?.parentElement
    if (!el) return undefined
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY
      const nav = document.querySelector('nav.fixed')
      const navH = nav && nav.getClientRects().length ? nav.getBoundingClientRect().height : 0
      // 40px below the board: the puzzle card's own padding and a little air
      const height = Math.max(160, window.innerHeight - top - navH - 40)
      setRoom((r) => (r.width === el.clientWidth && r.height === height ? r : { width: el.clientWidth, height }))
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    window.addEventListener('resize', measure)
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure) }
  }, [cards.length])
  const fit = fitBoard(board, room.width, room.height, GAP)

  useEffect(() => {
    if (!parseJsonField(puzzle.question)?.cards?.length) {
      setLocalPuzzle(generatePuzzle(puzzle.difficulty || 'medium'))
    }
    setFlipped(new Set())
    setMatched(new Set())
    setFirst(null)
    setSecond(null)
    setMoves(0)
    setDone(false)
    setLocked(false)
  }, [puzzle.puzzleId])

  const handleCardClick = (index) => {
    if (done || locked || flipped.has(index) || matched.has(index)) return

    if (first === null) {
      setFirst(index)
      setFlipped(new Set([index]))
    } else if (second === null && index !== first) {
      setSecond(index)
      setFlipped(new Set([first, index]))
      setMoves(m => m + 1)
      setLocked(true)

      const card1 = cards[first]
      const card2 = cards[index]
      const isMatch = card1.id === card2.id

      setTimeout(() => {
        if (isMatch) {
          const newMatched = new Set([...matched, first, index])
          setMatched(newMatched)

          // Check if all matched
          if (newMatched.size >= cards.length) {
            setDone(true)
            const maxMoves = cards.length * 2
            const passed = moves + 1 <= maxMoves
            setTimeout(() => onAnswer(true, `${moves + 1} moves`), 800)
          }
        }
        setFlipped(new Set())
        setFirst(null)
        setSecond(null)
        setLocked(false)
      }, 800)
    }
  }

  // One stable callback for the timer: a new function each render restarted its 1 s tick on every flip, so steady
  // clicking held the clock still.
  const timeUpRef = useRef(null)
  timeUpRef.current = () => {
    if (!done) {
      setDone(true)
      onAnswer(false, `${matched.size / 2} pairs found`)
    }
  }
  const [handleTimeUp] = useState(() => () => timeUpRef.current?.())

  return (
    <div className="space-y-5">
      <PuzzleTimer timerStr={p.timer || timerFor(Math.floor(cards.length / 2))} onTimeUp={handleTimeUp} paused={done} />

      <div className="flex items-center justify-between">
        <select
          value={theme}
          onChange={onThemeChange}
          aria-label="Theme"
          title="Theme"
          data-testid="csm-theme"
          className="bg-white/10 text-white text-sm rounded-lg border border-white/20 px-2 py-1 focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          {THEMES.map((t) => (
            <option key={t.id} value={t.id} style={{ color: '#111827', backgroundColor: '#ffffff' }}>
              {t.icon} {t.label}
            </option>
          ))}
        </select>
        <p className="text-white/70 text-xs" data-testid="csm-progress">Moves: {moves} | Pairs: {matched.size / 2}/{Math.floor(cards.length / 2)}</p>
      </div>

      {/* Card grid */}
      <div className="w-full">
      <div
        ref={gridRef}
        className="mx-auto"
        data-testid="csm-grid"
        data-cols={fit.cols}
        data-rows={fit.rows}
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${fit.cols}, ${fit.cell}px)`,
          gridAutoRows: `${fit.cell}px`,
          gap: `${GAP}px`,
          width: 'max-content',
        }}
      >
        {cards.map((card, index) => {
          const isFlipped = flipped.has(index)
          const isMatched = matched.has(index)
          const showFace = isFlipped || isMatched
          const label = cardLabel(theme, card)
          const { glyph } = symbolFor(theme, card.shape)
          const faceSize = Math.round(fit.cell * (glyph ? 0.8 : 0.56))
          // Face down: a purple back with a clear "?". Turned now: dark face, amber ring and glow. Matched: dark face,
          // green ring and a check badge. The dark face keeps every colour readable (CARD_FACE).
          const state = isMatched ? 'matched' : isFlipped ? 'flipped' : 'hidden'

          return (
            <motion.button
              key={index}
              whileTap={!done && !showFace ? { scale: 0.9 } : {}}
              animate={{ scale: state === 'flipped' ? 1.06 : 1 }}
              onClick={() => handleCardClick(index)}
              disabled={done}
              aria-label={showFace ? `${label}${isMatched ? ', matched' : ''}` : `Card ${index + 1}, hidden`}
              data-pair={card.id}
              data-color={card.color}
              data-state={state}
              className={`relative rounded-lg flex items-center justify-center transition-colors ${
                state === 'matched'
                  ? 'border-[3px] border-emerald-400'
                  : state === 'flipped'
                  ? 'border-[3px] border-amber-300 shadow-[0_0_0_3px_rgba(252,211,77,0.45),0_0_16px_rgba(252,211,77,0.55)] z-10'
                  : 'bg-gradient-to-br from-indigo-500/60 to-fuchsia-500/50 border-2 border-white/40 hover:border-white/80 hover:brightness-110'
              }`}
              style={{ width: fit.cell, height: fit.cell, ...(showFace ? { backgroundColor: CARD_FACE } : {}) }}
            >
              {showFace ? (
                <motion.div
                  initial={{ rotateY: 90 }}
                  animate={{ rotateY: 0 }}
                  className="flex items-center justify-center"
                  title={label}
                >
                  {glyph ? renderSymbol(glyph, card.color, faceSize) : renderShape(card.shape, card.color, faceSize)}
                </motion.div>
              ) : (
                <span className="text-white/80 font-bold select-none" style={{ fontSize: Math.round(fit.cell * 0.36) }}>?</span>
              )}
              {isMatched && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 -right-1.5 rounded-full bg-emerald-500 text-white font-bold flex items-center justify-center shadow ring-2 ring-white/80"
                  style={{ width: Math.max(16, Math.round(fit.cell * 0.3)), height: Math.max(16, Math.round(fit.cell * 0.3)), fontSize: Math.max(10, Math.round(fit.cell * 0.2)) }}
                >
                  {'\u2713'}
                </span>
              )}
            </motion.button>
          )
        })}
      </div>
      </div>

      {done && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center p-4 rounded-xl bg-green-500/20 text-green-300"
        >
          <p className="font-bold text-lg">All pairs found in {moves} moves!</p>
        </motion.div>
      )}
    </div>
  )
}
