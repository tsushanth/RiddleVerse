import { useState, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { Check, X } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField } from './puzzleUtils'
import { readPayload } from './dualCardPayload'

// Payload shapes (all fields beyond the first four are optional, so payloads the server already sends render as before):
//   question = JSON { category, cardA, cardB, comparison }                      plain: every stat visible (old)
//            + { variant: 'hidden', hidden: { a: [keys], b: [keys] }, explain }   masked stats, revealed after the answer
//            + { variant: 'units', units: { unit, a, b, rule } }                  same quantity in different units
// Today the server sends none of these for dualcard (no generator or cache entry in web/backend), so the play page falls
// back to the local generator in dualCardData.js; if rows ever arrive they use the same shape.

// The fact tables and generator are a separate chunk, loaded only when a puzzle has to be generated here.
async function generatePuzzle(difficulty) {
  const m = await import('./dualCardData')
  return m.drawPuzzle(difficulty, m.session)
}

function MaskedValue() {
  return (
    <span
      role="img"
      aria-label="hidden value"
      className="inline-flex items-center justify-center min-w-[2.5rem] px-2 rounded border border-dashed border-white/50 bg-white/5 text-white font-bold"
    >
      <span aria-hidden="true">?</span>
    </span>
  )
}

function CardDisplay({ card, hiddenKeys, revealed }) {
  const entries = Object.entries(card).filter(([k]) => k !== 'name')
  return (
    <div className="bg-white/10 rounded-xl p-3 sm:p-4 border border-white/15 flex-1 min-w-0">
      <h4 className="text-white font-bold text-base sm:text-lg text-center mb-3 break-words">{card.name}</h4>
      <div className="space-y-1.5">
        {entries.map(([key, val]) => {
          const masked = hiddenKeys.has(key)
          const showMask = masked && !revealed
          return (
            <div key={key} className="flex flex-col min-[420px]:flex-row min-[420px]:justify-between gap-0.5 text-sm">
              <span className="text-white/50 capitalize">{key}</span>
              <span className="text-white font-medium break-words min-[420px]:text-right">
                {showMask ? <MaskedValue /> : val}
                {masked && revealed && <span className="ml-1 text-xs text-amber-300">(was hidden)</span>}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function DualCardPuzzle({ puzzle, onAnswer }) {
  const [localPuzzle, setLocalPuzzle] = useState(null)
  const p = localPuzzle || puzzle

  const parsed = parseJsonField(p.question)
  const { variant, category, cardA, cardB, comparison, hiddenA, hiddenB, units, explain } = readPayload(parsed, p.question)
  const correctAnswer = (p.answer || '').toString().trim()
  const options = p.options || []

  const [selected, setSelected] = useState(null)
  const [revealed, setRevealed] = useState(false)
  const [timedOut, setTimedOut] = useState(false)
  const answerTimer = useRef(null)

  useEffect(() => {
    let cancelled = false
    if (!puzzle.question && !puzzle.answer) {
      generatePuzzle(puzzle.difficulty).then((g) => { if (!cancelled) setLocalPuzzle(g) }).catch(() => {})
    }
    setSelected(null)
    setRevealed(false)
    setTimedOut(false)
    return () => { cancelled = true }
  }, [puzzle.puzzleId])

  useEffect(() => () => clearTimeout(answerTimer.current), [])

  // The plain variant keeps its 1 s pause; the new variants hold the reveal longer so the hidden values / the converted
  // numbers can be read before the play page moves on.
  const revealMs = variant === 'plain' ? 1000 : 3500

  const handleSelect = (opt) => {
    if (revealed) return
    setSelected(opt)
    setRevealed(true)
    const isCorrect = opt.toLowerCase().trim() === correctAnswer.toLowerCase()
    answerTimer.current = setTimeout(() => onAnswer(isCorrect, opt), revealMs)
  }

  const handleTimeUp = () => {
    if (!revealed) {
      setRevealed(true)
      setTimedOut(true)
      onAnswer(false, '')
    }
  }

  const gotIt = revealed && selected && selected.toLowerCase().trim() === correctAnswer.toLowerCase()

  return (
    <div className="space-y-5">
      <PuzzleTimer timerStr={p.timer || '0:20'} onTimeUp={handleTimeUp} paused={revealed} />

      <div className="text-center space-y-1">
        {category && <p className="text-purple-400 text-xs font-semibold uppercase tracking-widest">{category}</p>}
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">Dual Card Compare</p>
        {variant === 'hidden' && (
          <p className="text-white/70 text-xs">Some values are hidden (?). Use the clues on the cards.</p>
        )}
        {variant === 'units' && <p className="text-white/70 text-xs">The cards use different units. Convert before you compare.</p>}
      </div>

      {/* Cards side by side */}
      <div className="flex gap-2 sm:gap-3">
        <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="flex-1 min-w-0 flex">
          <CardDisplay card={cardA} hiddenKeys={hiddenA} revealed={revealed} />
        </motion.div>
        <div className="flex items-center">
          <span className="text-white/30 font-bold text-base sm:text-xl">VS</span>
        </div>
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="flex-1 min-w-0 flex">
          <CardDisplay card={cardB} hiddenKeys={hiddenB} revealed={revealed} />
        </motion.div>
      </div>

      {/* Question */}
      <div className="bg-amber-500/10 rounded-xl p-3 border border-amber-500/20 text-center">
        <p className="text-white font-medium">{comparison}</p>
      </div>

      {/* Answer options */}
      <div className="grid grid-cols-2 gap-3">
        {options.map((opt, i) => {
          const isCorrectOpt = opt.toLowerCase().trim() === correctAnswer.toLowerCase()
          const isSel = opt === selected
          const wrongSel = revealed && isSel && !isCorrectOpt
          return (
            <motion.button
              key={i}
              whileTap={!revealed ? { scale: 0.95 } : {}}
              onClick={() => handleSelect(opt)}
              disabled={revealed}
              className={`py-4 px-2 rounded-xl border-2 font-bold text-base sm:text-lg transition-all break-words ${
                revealed && isCorrectOpt
                  ? 'bg-green-500/30 border-green-400 text-green-300'
                  : wrongSel
                  ? 'bg-red-500/30 border-red-400 text-red-300'
                  : revealed
                  ? 'bg-white/5 border-white/10 text-white/30'
                  : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
              } ${wrongSel ? 'border-dashed' : ''}`}
            >
              {/* The icon and words carry the result too, so colour is never the only signal. */}
              {revealed && isCorrectOpt && <Check aria-hidden="true" size={18} className="inline mr-1 -mt-0.5" />}
              {wrongSel && <X aria-hidden="true" size={18} className="inline mr-1 -mt-0.5" />}
              {opt}
              {revealed && isCorrectOpt && <span className="sr-only"> (correct answer)</span>}
              {wrongSel && <span className="sr-only"> (your answer, incorrect)</span>}
            </motion.button>
          )
        })}
      </div>

      {/* Reveal (new variants only; the plain variant shows nothing extra, as before) */}
      <div aria-live="polite">
        {revealed && variant !== 'plain' && (
          <div className="bg-white/5 rounded-xl p-3 border border-white/15 text-sm text-white/80 space-y-1">
            <p className="font-semibold text-white">
              {gotIt ? 'Correct.' : timedOut ? `Time is up. The answer is ${correctAnswer}.` : `Not quite. The answer is ${correctAnswer}.`}
            </p>
            {variant === 'units' && units && (
              <>
                <p>
                  Same unit ({units.unit}): {cardA.name} {units.a}, {cardB.name} {units.b}
                </p>
                {units.rule && <p className="text-white/60">{units.rule}</p>}
              </>
            )}
            {variant === 'hidden' && explain && <p className="text-white/60">{explain}</p>}
          </div>
        )}
      </div>
    </div>
  )
}
