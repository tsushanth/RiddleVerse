import { useState, useMemo, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import { Eye, EyeOff, Check } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField } from './puzzleUtils'
import { clock, generateTrianglePositions, generateTrianglePuzzle, levelConfig } from './triangleDotLevels'

// Board colours. The board sits on its own dark panel so contrast does not depend on the page's purple gradient or the
// glass card behind it (WCAG non-text contrast, 3:1 minimum, measured against PANEL):
//   shown / selected dot #facc15 10.4:1, empty slot outline #a5b4fc 8.0:1, correct #22c55e 7.0:1 (plus a check mark,
//   6.5:1 on the green), wrong #ef4444 4.3:1 (plus a white cross, 3.8:1), missed = dashed #22c55e ring 7.0:1.
//   Labels: white 16:1, amber-300 11.1:1. (Before: #a855f7 dots on the #667eea..#764ba2 gradient were 1.1-1.6:1.)
export const PANEL = '#1e1b4b'
const SLOT_FILL = '#312e81'
const SLOT_RING = '#a5b4fc'
const DOT = '#facc15'
const DOT_RING = '#fef9c3'
const RIGHT = '#22c55e'
const WRONG = '#ef4444'

export default function TriangleDotMemoryPuzzle({ puzzle, onAnswer }) {
  // A puzzle with no board (the server has none for this game) gets one built for the chosen level, in the same render,
  // so a level change never shows the previous level's board. The key gives every board fresh state.
  const p = useMemo(
    () => (!puzzle.question && !puzzle.answer ? generateTrianglePuzzle(puzzle.difficulty) : puzzle),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [puzzle.puzzleId, puzzle.difficulty, puzzle.question, puzzle.answer],
  )
  return <TriangleBoard key={`${p.puzzleId}:${p.difficulty}`} p={p} onAnswer={onAnswer} />
}

function TriangleBoard({ p, onAnswer }) {
  const cfg = levelConfig(p.difficulty)
  const parsed = parseJsonField(p.question)
  const answerParsed = parseJsonField(p.answer)
  const rows = parsed?.rows || cfg.rows
  const positions = parsed?.positions || generateTrianglePositions(rows)
  const correctFilled = new Set(Array.isArray(answerParsed) ? answerParsed : (parsed?.filled || []))

  const [phase, setPhase] = useState('memorize')
  const [userSelection, setUserSelection] = useState(new Set())
  const [submitted, setSubmitted] = useState(false)
  const [isCorrect, setIsCorrect] = useState(null)

  const toggleDot = (id) => {
    if (submitted || phase === 'memorize') return
    setUserSelection(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSubmit = () => {
    if (submitted) return
    setSubmitted(true)
    const userArr = [...userSelection].sort((a, b) => a - b)
    const correctArr = [...correctFilled].sort((a, b) => a - b)
    const correct = userArr.length === correctArr.length && userArr.every((v, i) => v === correctArr[i])
    setIsCorrect(correct)
    setTimeout(() => onAnswer(correct, `${userArr.length}/${correctArr.length}`), 800)
  }

  // The countdown alone ends the memorize phase, so the board hides exactly when the timer reaches 0:00 (it used to hide
  // after a fixed 3 s while the timer showed 0:05). A stable callback keeps PuzzleTimer's 1 s interval from restarting on
  // every tap.
  const latest = useRef({})
  latest.current = { phase, submitted, handleSubmit }
  const handleTimeUp = useCallback(() => {
    const { phase: ph, submitted: done, handleSubmit: submit } = latest.current
    if (ph === 'memorize') setPhase('recall')
    else if (!done) submit()
  }, [])

  // Compute SVG dimensions
  const maxX = Math.max(...positions.map(pos => pos.x)) + 50 // dots are r=21 on a 50 px pitch
  const maxY = Math.max(...positions.map(pos => pos.y)) + 50
  // Bigger triangles get a wider board so a 7-row Master dot stays about as large on screen as an Easy one.
  const boardWidth = Math.min(460, 150 + rows * 45)

  return (
    <div className="space-y-5">
      <PuzzleTimer
        timerStr={phase === 'memorize' ? clock(cfg.memorizeSeconds) : (p.timer || clock(cfg.recallSeconds))}
        onTimeUp={handleTimeUp}
        paused={submitted}
        key={phase}
      />

      <div
        className="rounded-2xl px-4 py-4 space-y-3"
        style={{ background: PANEL }}
        data-testid="tridot-board"
        data-rows={rows}
        data-dots={correctFilled.size}
        data-phase={phase}
      >
        <div className="flex items-center gap-2 justify-center">
          {phase === 'memorize' ? (
            <>
              <Eye size={18} className="text-yellow-300" aria-hidden="true" />
              <p className="text-white text-sm font-semibold uppercase tracking-widest">Memorize the Dots</p>
            </>
          ) : (
            <>
              <EyeOff size={18} className="text-amber-300" aria-hidden="true" />
              <p className="text-amber-300 text-sm font-semibold uppercase tracking-widest">Recreate the Pattern</p>
            </>
          )}
        </div>

        {/* Triangle grid */}
        <div className="flex justify-center">
          <svg viewBox={`-10 -10 ${maxX + 20} ${maxY + 20}`} className="w-full" style={{ maxWidth: boardWidth }} role="group" aria-label={`Triangle of ${positions.length} dots`}>
            {positions.map(pos => {
              const isFilled = correctFilled.has(pos.id)
              const isSelected = userSelection.has(pos.id)
              const showPattern = phase === 'memorize' && isFilled
              const showCorrect = submitted && isFilled && isSelected
              const showMissed = submitted && isFilled && !isSelected
              const showWrong = submitted && !isFilled && isSelected
              const cx = pos.x + 25
              const cy = pos.y + 25

              // Every state differs by shape as well as colour: filled yellow = shown / chosen, a check = right,
              // a cross = wrong, a dashed ring = a dot that was missed, an outlined hollow = empty.
              let fill = SLOT_FILL
              let stroke = SLOT_RING
              let dash
              let state = 'empty'
              if (showCorrect) { fill = RIGHT; stroke = '#bbf7d0'; state = 'correct' }
              else if (showWrong) { fill = WRONG; stroke = '#fecaca'; state = 'wrong' }
              else if (showMissed) { fill = SLOT_FILL; stroke = RIGHT; dash = '5 4'; state = 'missed' }
              else if (showPattern || (isSelected && !submitted)) { fill = DOT; stroke = DOT_RING; state = showPattern ? 'shown' : 'selected' }

              return (
                <g
                  key={pos.id}
                  data-dot={pos.id}
                  data-state={state}
                  onClick={() => toggleDot(pos.id)}
                  style={{ cursor: phase === 'recall' && !submitted ? 'pointer' : 'default' }}
                >
                  <circle cx={cx} cy={cy} r={21} fill={fill} stroke={stroke} strokeWidth={state === 'missed' ? 3.5 : 2.5} strokeDasharray={dash} />
                  {state === 'correct' && (
                    <path d={`M${cx - 8} ${cy} l6 6 l11 -12`} fill="none" stroke="#052e16" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
                  )}
                  {state === 'wrong' && (
                    <path d={`M${cx - 7} ${cy - 7} l14 14 M${cx + 7} ${cy - 7} l-14 14`} fill="none" stroke="#ffffff" strokeWidth={3.5} strokeLinecap="round" />
                  )}
                </g>
              )
            })}
          </svg>
        </div>

        <p className="text-white/85 text-xs text-center">
          {submitted
            ? 'Check = right, cross = wrong, dashed ring = missed'
            : phase === 'memorize'
              ? `Remember ${correctFilled.size} highlighted dots!`
              : `Tap ${correctFilled.size} dots to recreate the pattern`}
        </p>
      </div>

      {phase === 'recall' && !submitted && (
        <div className="flex gap-3">
          <button
            onClick={() => setUserSelection(new Set())}
            className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white/70 px-4 py-2.5 rounded-xl transition-colors text-sm"
          >
            Clear
          </button>
          <button
            onClick={handleSubmit}
            disabled={userSelection.size === 0}
            className="flex-1 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 disabled:bg-green-500/50 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
          >
            <Check size={18} />
            Check ({userSelection.size}/{correctFilled.size})
          </button>
        </div>
      )}

      {submitted && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className={`text-center p-4 rounded-xl ${
            isCorrect ? 'bg-green-500/20 text-green-300' : 'bg-red-500/20 text-red-300'
          }`}
        >
          <p className="font-bold text-lg">{isCorrect ? 'Perfect match!' : 'Not quite right'}</p>
        </motion.div>
      )}
    </div>
  )
}
